"""Event-driven ETA tasks and lightweight reconciliation for Incident SLA & recovery."""

from __future__ import annotations

import logging
from datetime import timedelta

from celery import shared_task
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

ACTIVE_STATUSES = ("open", "investigating", "identified", "mitigated")


def schedule_sla_checks(incident) -> None:
    """Schedule exact-time Celery ETA checks for an open incident's response and resolution deadlines."""
    if not incident or incident.status in ("resolved", "closed"):
        return
    now = timezone.now()
    due_dates = []
    if not incident.acknowledged_at and incident.sla_response_due_at and not incident.sla_response_breached_at:
        due_dates.append(incident.sla_response_due_at)
    if incident.sla_resolution_due_at and not incident.sla_resolution_breached_at:
        due_dates.append(incident.sla_resolution_due_at)

    if not due_dates:
        return

    inc_id = str(incident.id)

    def _enqueue():
        for due_at in due_dates:
            try:
                eta = due_at if due_at > now else now + timedelta(seconds=2)
                check_incident_sla_breach.apply_async(args=[inc_id], eta=eta)
            except Exception as exc:
                logger.debug("Skipping SLA ETA enqueue for incident %s: %s", inc_id, exc)

    transaction.on_commit(_enqueue)


def schedule_recovery_check(incident_id, countdown_seconds: int = 600) -> None:
    """Schedule a one-shot recovery verification task after the sustained healthy window."""
    inc_id = str(incident_id)
    delay = max(60, int(countdown_seconds))

    def _enqueue():
        try:
            check_incident_recovery.apply_async(args=[inc_id], countdown=delay)
        except Exception as exc:
            logger.debug("Skipping recovery countdown enqueue for incident %s: %s", inc_id, exc)

    transaction.on_commit(_enqueue)


def _record_breach_for_incident(
    incident,
    *,
    now,
    safe_mode: bool = False,
    maintenance_windows=None,
) -> list[str]:
    """Idempotently record response/resolution SLA breaches on a locked incident row."""
    from .models import IncidentTimelineEvent
    from .services import IncidentService
    from .sla import evaluate_incident_sla, format_duration_es

    if incident.status not in ACTIVE_STATUSES:
        return []

    if safe_mode and incident.opened_at and (now - incident.opened_at) > timedelta(days=7):
        return []

    sla = evaluate_incident_sla(incident, now=now, maintenance_windows=maintenance_windows)
    if sla["is_paused"]:
        return []

    breached_metrics: list[str] = []
    update_fields: list[str] = []

    if (
        not incident.acknowledged_at
        and incident.sla_response_breached_at is None
        and sla["response"]["status"] == "breached"
    ):
        incident.sla_response_breached_at = now
        update_fields.append("sla_response_breached_at")
        breached_metrics.append("response")

    if (
        incident.sla_resolution_breached_at is None
        and sla["resolution"]["status"] == "breached"
    ):
        incident.sla_resolution_breached_at = now
        update_fields.append("sla_resolution_breached_at")
        breached_metrics.append("resolution")

    if not update_fields:
        return []

    update_fields.append("updated_at")
    incident.save(update_fields=update_fields)

    from datetime import timezone as dt_timezone
    from django.utils.dateparse import parse_datetime

    for metric in breached_metrics:
        label = "Respuesta (MTTA)" if metric == "response" else "Resolución (MTTR)"
        target_min = sla[metric]["target_minutes"]
        overdue_min = sla[metric]["overdue_minutes"]
        due_raw = sla[metric].get("due_at")
        breach_ref = parse_datetime(due_raw) if isinstance(due_raw, str) else None
        breach_dt = (breach_ref or now).astimezone(dt_timezone.utc)
        breach_clock = breach_dt.strftime("%H:%M UTC")
        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.SLA_BREACHED,
            description=(
                f"Incumplimiento de SLA de {label} · vencido a las {breach_clock} "
                f"(meta {format_duration_es(target_min)})"
            ),
            new_value=metric,
            actor_name="Sistema",
            metadata={
                "metric": metric,
                "target_minutes": target_min,
                "overdue_minutes": overdue_min,
                "safe_mode": safe_mode,
            },
        )

    IncidentService.invalidate_stats_cache(incident.organization_id)
    if not safe_mode:
        try:
            from .webhooks import emit_incident_webhook

            emit_incident_webhook(
                incident,
                "incident_sla_breached",
                extra={"breached_metrics": breached_metrics},
                safe_mode=safe_mode,
            )
        except Exception as exc:
            logger.debug("Skipping SLA breach webhook for incident %s: %s", incident.id, exc)
    return breached_metrics


@shared_task(name="incidents.check_sla_breach")
def check_incident_sla_breach(incident_id: str, safe_mode: bool = False):
    """Exact-time ETA task verifying SLA breach for a single incident."""
    from .models import Incident

    now = timezone.now()
    with transaction.atomic():
        inc = (
            Incident.objects.select_for_update(skip_locked=True)
            .filter(id=incident_id, status__in=ACTIVE_STATUSES)
            .first()
        )
        if not inc:
            return []
        return _record_breach_for_incident(inc, now=now, safe_mode=safe_mode)


@shared_task(name="incidents.evaluate_sla_breaches")
def evaluate_sla_breaches(safe_mode: bool = False, batch_size: int = 200):
    """Batch-evaluate open incidents past their SLA due dates using composite indexes & skip_locked."""
    from .models import Incident
    from .sla import preload_maintenance_windows

    now = timezone.now()
    qs = Incident.objects.filter(status__in=ACTIVE_STATUSES).filter(
        Q(acknowledged_at__isnull=True, sla_response_breached_at__isnull=True, sla_response_due_at__lte=now)
        | Q(sla_resolution_breached_at__isnull=True, sla_resolution_due_at__lte=now)
    )
    if safe_mode:
        qs = qs.filter(opened_at__gte=now - timedelta(days=7))

    candidate_ids = list(qs.order_by("opened_at").values_list("id", flat=True)[:batch_size])
    if not candidate_ids:
        return 0

    windows_by_org = {}
    breached_count = 0
    for inc_id in candidate_ids:
        with transaction.atomic():
            inc = (
                Incident.objects.select_for_update(skip_locked=True)
                .filter(id=inc_id, status__in=ACTIVE_STATUSES)
                .first()
            )
            if not inc:
                continue
            if inc.organization_id not in windows_by_org:
                windows_by_org[inc.organization_id] = preload_maintenance_windows(inc.organization_id)
            metrics = _record_breach_for_incident(
                inc,
                now=now,
                safe_mode=safe_mode,
                maintenance_windows=windows_by_org[inc.organization_id],
            )
            if metrics:
                breached_count += 1

    return breached_count


@shared_task(name="incidents.check_recovery")
def check_incident_recovery(incident_id: str):
    """One-shot event-driven recovery check for an incident after its last alert resolves."""
    from .models import Incident
    from .services import IncidentService

    inc = Incident.objects.filter(id=incident_id, status__in=ACTIVE_STATUSES).only("id", "organization_id").first()
    if not inc:
        return 0
    return IncidentService.auto_close_recovered_incidents(
        organization_id=inc.organization_id, incident_id=inc.id
    )


@shared_task(name="incidents.reconcile")
def reconcile_incidents():
    """Lightweight safety-net reconciliation every 10 minutes (rescues any ETA lost on Redis restart)."""
    from .services import IncidentService

    breaches = evaluate_sla_breaches(safe_mode=False, batch_size=200)
    recovered = IncidentService.auto_close_recovered_incidents()
    logger.info("Incident reconciliation complete: breaches=%s recovered=%s", breaches, recovered)
    return {"breaches": breaches, "recovered": recovered}


@shared_task(name="incidents.auto_close_resolved")
def auto_close_resolved_incidents():
    """Backward-compatible task alias delegating to reconcile_incidents."""
    return reconcile_incidents()
