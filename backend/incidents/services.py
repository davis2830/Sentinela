from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Incident, IncidentAlert, IncidentResponder, IncidentTimelineEvent

User = get_user_model()


class IncidentService:
    """Service for enterprise incident management.

    Handles incident lifecycle (open, investigate, identify, mitigate, resolve, close),
    alert linking, RCA post-mortems, MTTA/MTTR calculation, and collaborative timeline tracking.
    All business logic lives here, not in views.
    """

    @staticmethod
    def invalidate_stats_cache(organization_id):
        """Invalidate cached incident stats for an organization."""
        if not organization_id:
            return
        from django.core.cache import cache

        cache.delete(f"incidents_stats_{organization_id}")

    @staticmethod
    def list_incidents(
        organization_id,
        status_filter=None,
        priority_filter=None,
        target_type=None,
        assigned_to=None,
        date_from=None,
        date_to=None,
    ):
        """Return incidents for an organization with N+1 annotations and optional date/scope filters."""
        from django.db.models import Count

        qs = (
            Incident.objects.filter(organization_id=organization_id)
            .select_related("assigned_team", "assigned_to", "acknowledged_by", "resolved_by")
            .prefetch_related("responders")
            .annotate(alerts_count_annotated=Count("incident_alerts", distinct=True))
        )
        if status_filter and status_filter != "all":
            if status_filter == "active":
                qs = qs.exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
            else:
                qs = qs.filter(status=status_filter)
        if priority_filter and priority_filter != "all":
            qs = qs.filter(priority=priority_filter)
        if target_type and target_type != "all":
            qs = qs.filter(target_type=target_type)
        if assigned_to:
            qs = qs.filter(Q(assigned_to_id=assigned_to) | Q(responders__user_id=assigned_to)).distinct()
        if date_from is not None:
            qs = qs.filter(opened_at__gte=date_from)
        if date_to is not None:
            qs = qs.filter(opened_at__lte=date_to)
        return qs.order_by("-opened_at")

    @staticmethod
    def get_incident(incident_id, organization_id):
        """Return a single incident by ID within an organization."""
        return (
            Incident.objects.select_related(
                "assigned_team", "assigned_to", "acknowledged_by", "resolved_by"
            )
            .prefetch_related("responders", "attachments")
            .get(id=incident_id, organization_id=organization_id)
        )

    @staticmethod
    def _sync_commander(incident, user, assigned_by=None):
        """Keep Incident.assigned_to and IncidentResponder(role='commander') strictly in sync."""
        existing_commanders = list(
            IncidentResponder.objects.filter(incident=incident, role=IncidentResponder.Role.COMMANDER)
        )
        if user is None:
            for cmd in existing_commanders:
                cmd.role = IncidentResponder.Role.RESPONDER
                cmd.save(update_fields=["role", "updated_at"])
            return

        user_name = user.get_full_name() or user.email
        for cmd in existing_commanders:
            if cmd.user_id != user.id:
                cmd.role = IncidentResponder.Role.RESPONDER
                cmd.save(update_fields=["role", "updated_at"])

        responder, created = IncidentResponder.objects.get_or_create(
            incident=incident,
            user=user,
            defaults={
                "user_name": user_name[:255],
                "role": IncidentResponder.Role.COMMANDER,
                "assigned_by": assigned_by,
            },
        )
        if not created:
            update_fields = []
            if responder.role != IncidentResponder.Role.COMMANDER:
                responder.role = IncidentResponder.Role.COMMANDER
                update_fields.append("role")
            if responder.user_name != user_name[:255]:
                responder.user_name = user_name[:255]
                update_fields.append("user_name")
            if update_fields:
                update_fields.append("updated_at")
                responder.save(update_fields=update_fields)

    @staticmethod
    def _record_responder_ack(incident, actor, now):
        """Mark individual response timestamp for a human responder on their first action."""
        if not actor or not getattr(actor, "id", None):
            return
        IncidentResponder.objects.filter(
            incident=incident,
            user_id=actor.id,
            acknowledged_at__isnull=True,
        ).update(acknowledged_at=now)

    @staticmethod
    @transaction.atomic
    def create_incident(
        organization_id,
        title,
        description="",
        priority="medium",
        impacted_service="",
        target_type="",
        target_id=None,
        assigned_to_id=None,
        assigned_team_id=None,
        actor_name="Sistema",
        actor=None,
    ):
        """Create a new incident and record a timeline event."""
        from common.tenant_references import require_target
        require_target(organization_id, target_type, target_id)
        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email
        assigned_to = None
        assigned_to_name = ""
        if assigned_to_id:
            try:
                assigned_to = User.objects.get(id=assigned_to_id, organization_id=organization_id)
                assigned_to_name = assigned_to.get_full_name() or assigned_to.email
            except User.DoesNotExist:
                raise ValueError("Usuario no encontrado en la organización.") from None

        assigned_team = None
        assigned_team_name = ""
        if assigned_team_id:
            from users.models import Team
            try:
                assigned_team = Team.objects.get(id=assigned_team_id, organization_id=organization_id)
                assigned_team_name = assigned_team.name
            except Team.DoesNotExist:
                raise ValueError("Equipo no encontrado en la organización.") from None

        incident = Incident.objects.create(
            organization_id=organization_id,
            title=title,
            description=description,
            priority=priority,
            status=Incident.Status.OPEN,
            impacted_service=impacted_service,
            target_type=target_type,
            target_id=target_id,
            assigned_to=assigned_to,
            assigned_to_name=assigned_to_name,
            assigned_team=assigned_team,
            assigned_team_name=assigned_team_name,
        )

        from .sla import apply_sla_targets
        from .tasks import schedule_sla_checks

        apply_sla_targets(incident)
        incident.save(
            update_fields=[
                "sla_response_target_minutes",
                "sla_resolution_target_minutes",
                "sla_at_risk_threshold_pct",
                "sla_response_due_at",
                "sla_resolution_due_at",
            ]
        )
        schedule_sla_checks(incident)

        if assigned_to is not None:
            IncidentService._sync_commander(incident, assigned_to, assigned_by=actor)

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.CREATED,
            description=f"Incidente abierto: {title}",
            new_value=Incident.Status.OPEN,
            actor=actor,
            actor_name=actor_name,
        )

        if assigned_to_name or assigned_team_name:
            parts = []
            if assigned_to_name:
                parts.append(f"responsable {assigned_to_name}")
            if assigned_team_name:
                parts.append(f"equipo {assigned_team_name}")
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ASSIGNED,
                description=f"Incidente asignado a {' y '.join(parts)}",
                new_value=assigned_to_name or assigned_team_name,
                actor=actor,
                actor_name=actor_name,
            )

        if target_type and target_id:
            try:
                from .correlation import analyze_probable_cause

                analysis = analyze_probable_cause(incident)
                incident.probable_cause = analysis
                incident.save(update_fields=["probable_cause"])
                if analysis.get("summary") and analysis.get("confidence") != "none":
                    IncidentTimelineEvent.objects.create(
                        incident=incident,
                        event_type=IncidentTimelineEvent.EventType.NOTE_ADDED,
                        description=f"Causa probable detectada ({analysis['confidence']}): {analysis['summary']}",
                        actor_name="Sistema",
                    )
            except Exception as exc:
                import logging

                logging.getLogger(__name__).warning("Failed to compute probable_cause for incident %s: %s", incident.id, exc)

        IncidentService.invalidate_stats_cache(organization_id)
        try:
            from .webhooks import emit_incident_webhook

            emit_incident_webhook(incident, "incident_opened")
        except Exception:
            pass
        return incident

    @staticmethod
    @transaction.atomic
    def refresh_probable_cause(incident_id, organization_id):
        """Re-run deterministic cross-layer root-cause correlation for an incident."""
        from .correlation import analyze_probable_cause

        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        analysis = analyze_probable_cause(incident)
        incident.probable_cause = analysis
        incident.save(update_fields=["probable_cause"])
        IncidentService.invalidate_stats_cache(organization_id)
        return incident

    @staticmethod
    @transaction.atomic
    def close_incidents_for_resource(
        organization_id,
        target_type: str,
        target_id,
        reason: str = "Recurso pausado o eliminado",
        actor_name: str = "Sistema",
    ) -> int:
        """Auto-close open incidents when their monitored resource is paused or deleted."""
        if not target_type or not target_id:
            return 0
        open_qs = Incident.objects.filter(
            organization_id=organization_id,
            target_type=target_type,
            target_id=target_id,
        ).exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
        now = timezone.now()
        closed_count = 0
        for inc in open_qs:
            old_status = inc.status
            inc.status = Incident.Status.CLOSED
            if not inc.resolved_at:
                inc.resolved_at = now
            inc.closed_at = now
            if not inc.resolution_summary:
                inc.resolution_summary = reason
            inc.save(
                update_fields=[
                    "status",
                    "resolved_at",
                    "closed_at",
                    "resolution_summary",
                ]
            )
            IncidentTimelineEvent.objects.create(
                incident=inc,
                event_type=IncidentTimelineEvent.EventType.CLOSED,
                description=f"Incidente cerrado automáticamente: {reason}",
                old_value=old_status,
                new_value=Incident.Status.CLOSED,
                actor_name=actor_name,
            )
            closed_count += 1
        if closed_count:
            IncidentService.invalidate_stats_cache(organization_id)
        return closed_count

    @staticmethod
    def auto_close_recovered_incidents(organization_id=None, now=None, incident_id=None) -> int:
        """Close open incidents whose underlying resource has sustained recovery for max(10 min, 3x interval)
        and has zero active/acknowledged alerts remaining.
        """
        from datetime import datetime, timedelta, timezone as dt_timezone
        from collections import defaultdict
        from alerts.models import Alert
        from common.dashboard.classifier import classify_organization_resources
        from common.dashboard.service import invalidate_dashboard_cache
        from monitoring.models import MonitoringCheck
        from api_checks.models import APICheckResult
        from .sla import compute_maintenance_pause

        now = now or timezone.now()
        open_qs = (
            Incident.objects.exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
            .filter(target_id__isnull=False)
            .exclude(target_type="")
            .prefetch_related("incident_alerts")
        )
        if organization_id is not None:
            open_qs = open_qs.filter(organization_id=organization_id)
        if incident_id is not None:
            open_qs = open_qs.filter(id=incident_id)

        by_org = defaultdict(list)
        for inc in open_qs:
            by_org[inc.organization_id].append(inc)

        closed_total = 0
        for org_id, org_incidents in by_org.items():
            classified = classify_organization_resources(org_id, now=now)
            resource_map = classified["resource_by_target_key"]
            org_closed = 0

            for inc in org_incidents:
                res = resource_map.get((inc.target_type, str(inc.target_id)))
                if res is None or res.state != "healthy" or res.is_stale or res.last_check_at is None:
                    continue

                # Require ALL linked alerts AND target alerts to be resolved
                linked_ids = [ia.alert_id for ia in inc.incident_alerts.all()]
                has_unresolved = Alert.objects.filter(
                    organization_id=org_id,
                    status__in=[Alert.Status.ACTIVE, Alert.Status.ACKNOWLEDGED],
                ).filter(
                    Q(id__in=linked_ids) | Q(target_type=inc.target_type, target_id=inc.target_id)
                ).exists()
                if has_unresolved:
                    continue

                required_sec = max(600, 3 * int(res.cadence_seconds or 60))
                last_check_dt = datetime.fromtimestamp(res.last_check_at / 1000.0, tz=dt_timezone.utc)

                recovered_since = None
                if res.state_since is not None:
                    recovered_since = datetime.fromtimestamp(res.state_since / 1000.0, tz=dt_timezone.utc)
                else:
                    # Fallback strictly from resolved alert timestamp when transition row doesn't exist
                    last_res_dt = (
                        Alert.objects.filter(
                            organization_id=org_id,
                            resolved_at__isnull=False,
                        )
                        .filter(Q(id__in=linked_ids) | Q(target_type=inc.target_type, target_id=inc.target_id))
                        .order_by("-resolved_at")
                        .values_list("resolved_at", flat=True)
                        .first()
                    )
                    if last_res_dt is not None and last_check_dt >= last_res_dt:
                        recovered_since = last_res_dt

                if recovered_since is None:
                    continue
                if (now - recovered_since) < timedelta(seconds=required_sec):
                    continue

                # Verify sustained clean measurements during the recovery window
                if inc.target_type == "monitoring":
                    had_bad = MonitoringCheck.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status__in=["down", "error", "slow"],
                    ).exists()
                    has_up = MonitoringCheck.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status="up",
                    ).exists()
                    if had_bad or not has_up:
                        continue
                elif inc.target_type == "api_check":
                    had_bad = APICheckResult.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status__in=["fail", "error", "slow", "rate_limited"],
                    ).exists()
                    has_pass = APICheckResult.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status="pass",
                    ).exists()
                    if had_bad or not has_pass:
                        continue

                mins = max(10, int(round(required_sec / 60)))
                with transaction.atomic():
                    locked = Incident.objects.select_for_update().get(pk=inc.pk)
                    if locked.status in (Incident.Status.RESOLVED, Incident.Status.CLOSED):
                        continue
                    old_status = locked.status
                    locked.status = Incident.Status.RESOLVED
                    if not locked.resolved_at:
                        locked.resolved_at = now
                    if not locked.acknowledged_at:
                        locked.acknowledged_at = locked.resolved_at
                    paused_sec, _ = compute_maintenance_pause(locked, locked.opened_at, locked.resolved_at, now=now)
                    locked.sla_paused_total_seconds = paused_sec
                    locked.closed_by_system = True
                    if not locked.resolution_summary:
                        locked.resolution_summary = (
                            f"Recuperación sostenida durante {mins} min con todas las alertas resueltas"
                        )
                    locked.save(
                        update_fields=[
                            "status",
                            "acknowledged_at",
                            "resolved_at",
                            "sla_paused_total_seconds",
                            "closed_by_system",
                            "resolution_summary",
                            "updated_at",
                        ]
                    )
                    IncidentTimelineEvent.objects.create(
                        incident=locked,
                        event_type=IncidentTimelineEvent.EventType.RESOLVED,
                        description=locked.resolution_summary,
                        old_value=old_status,
                        new_value=Incident.Status.RESOLVED,
                        actor_name="Sistema",
                        metadata={"closed_by_system": True},
                    )
                    try:
                        from .webhooks import emit_incident_webhook

                        emit_incident_webhook(locked, "incident_resolved")
                    except Exception:
                        pass
                if locked.target_type == "monitoring" and locked.target_id:
                    from monitoring.endpoint_overview import invalidate_endpoint_overview_cache

                    invalidate_endpoint_overview_cache(org_id, locked.target_id)
                org_closed += 1
                closed_total += 1

            if org_closed:
                IncidentService.invalidate_stats_cache(org_id)
                invalidate_dashboard_cache(org_id)

        return closed_total

    @staticmethod
    def _format_duration_es(minutes: float) -> str:
        """Consistent integer-minute duration label matching frontend formatIncidentDuration."""
        mins = max(0, int(round(minutes)))
        if mins < 60:
            return f"{mins} min"
        hours = mins // 60
        rem = mins % 60
        if hours < 24:
            return f"{hours} h {rem} min" if rem else f"{hours} h"
        days = hours // 24
        rem_h = hours % 24
        return f"{days} d {rem_h} h" if rem_h else f"{days} d"

    @staticmethod
    @transaction.atomic
    def acknowledge_incident(incident_id, organization_id, actor):
        """Explicitly acknowledge an incident (race-safe with select_for_update)."""
        if actor is None:
            raise ValueError("Se requiere un usuario humano para reconocer un incidente.")

        now = timezone.now()
        actor_name = actor.get_full_name() or actor.email
        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)

        update_fields = []
        moved_from_open = False
        first_ack = False

        if not incident.acknowledged_at:
            incident.acknowledged_at = now
            incident.acknowledged_by = actor
            update_fields.extend(["acknowledged_at", "acknowledged_by"])
            first_ack = True

        if incident.status == Incident.Status.OPEN:
            incident.status = Incident.Status.INVESTIGATING
            update_fields.append("status")
            moved_from_open = True

        # Ensure actor is a responder (become Responsable if none assigned yet)
        if not incident.assigned_to_id:
            incident.assigned_to = actor
            incident.assigned_to_name = actor_name[:255]
            update_fields.extend(["assigned_to", "assigned_to_name"])
            IncidentService._sync_commander(incident, actor, assigned_by=actor)
        else:
            IncidentResponder.objects.get_or_create(
                incident=incident,
                user=actor,
                defaults={
                    "user_name": actor_name[:255],
                    "role": IncidentResponder.Role.RESPONDER,
                    "assigned_by": actor,
                    "acknowledged_at": now,
                },
            )

        IncidentService._record_responder_ack(incident, actor, now)

        if update_fields:
            update_fields.append("updated_at")
            incident.save(update_fields=update_fields)

        if first_ack or moved_from_open:
            mtta_min = (
                round(max(0.0, (incident.acknowledged_at - incident.opened_at).total_seconds() / 60.0), 1)
                if incident.opened_at and incident.acknowledged_at
                else 0.0
            )
            mtta_label = IncidentService._format_duration_es(mtta_min)
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ACKNOWLEDGED,
                description=f"Incidente reconocido por {actor_name} ({mtta_label} desde apertura)",
                old_value=Incident.Status.OPEN if moved_from_open else "",
                new_value=incident.status if moved_from_open else "acknowledged",
                actor=actor,
                actor_name=actor_name,
                metadata={"mtta_minutes": mtta_min},
            )
            IncidentService.invalidate_stats_cache(organization_id)
            try:
                from .webhooks import emit_incident_webhook

                emit_incident_webhook(incident, "incident_acknowledged")
            except Exception:
                pass

        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def update_status(
        incident_id,
        organization_id,
        new_status,
        actor_name="Sistema",
        actor=None,
        resolution_summary=None,
    ):
        """Update incident status, record timeline event and manage MTTA/MTTR & SLA timestamps."""
        from .sla import compute_maintenance_pause, evaluate_incident_sla
        from .tasks import schedule_sla_checks

        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        old_status = incident.status

        if old_status == new_status:
            return incident

        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        now = timezone.now()
        incident.status = new_status
        is_human = actor is not None or bool(actor_name and actor_name.strip().lower() != "sistema")
        event_metadata = {}

        terminal_states = (Incident.Status.RESOLVED, Incident.Status.CLOSED)
        reopened = old_status in terminal_states and new_status not in terminal_states
        if reopened:
            incident.resolved_at = None
            incident.resolved_by = None
            incident.closed_at = None
            incident.closed_by_system = False
            incident.reopened_count = int(incident.reopened_count or 0) + 1
            live_sla = evaluate_incident_sla(incident, now=now)
            incident.sla_response_breached_at = (
                (incident.sla_response_breached_at or now)
                if live_sla["response"]["status"] == "breached"
                else None
            )
            incident.sla_resolution_breached_at = (
                (incident.sla_resolution_breached_at or now)
                if live_sla["resolution"]["status"] == "breached"
                else None
            )
            event_metadata["reopened_count"] = incident.reopened_count

        # MTTA tracking: human moving to investigating, identified or mitigated counts as response
        if new_status in (
            Incident.Status.INVESTIGATING,
            Incident.Status.IDENTIFIED,
            Incident.Status.MITIGATED,
        ):
            if is_human and not incident.acknowledged_at:
                incident.acknowledged_at = now
                if actor is not None:
                    incident.acknowledged_by = actor

        # Mitigation milestone
        if new_status == Incident.Status.MITIGATED:
            if not incident.mitigated_at:
                incident.mitigated_at = now

        # MTTR tracking: resolved sets resolved_at ONLY (never overwrites closed_at)
        if new_status == Incident.Status.RESOLVED:
            if not incident.resolved_at:
                incident.resolved_at = now
            if actor is not None:
                incident.resolved_by = actor
            if resolution_summary and str(resolution_summary).strip():
                incident.resolution_summary = str(resolution_summary).strip()
            if not incident.acknowledged_at:
                incident.acknowledged_at = incident.resolved_at
                if actor is not None:
                    incident.acknowledged_by = actor
                event_metadata["acknowledged_implicitly"] = True
            paused_sec, _ = compute_maintenance_pause(incident, incident.opened_at, incident.resolved_at, now=now)
            incident.sla_paused_total_seconds = paused_sec

        # Final closure
        if new_status == Incident.Status.CLOSED:
            if not incident.resolved_at:
                incident.resolved_at = now
            if actor is not None and not incident.resolved_by_id:
                incident.resolved_by = actor
            if resolution_summary and str(resolution_summary).strip():
                incident.resolution_summary = str(resolution_summary).strip()
            if not incident.closed_at:
                incident.closed_at = now
            if not incident.acknowledged_at:
                incident.acknowledged_at = incident.resolved_at
                if actor is not None:
                    incident.acknowledged_by = actor
                event_metadata["acknowledged_implicitly"] = True
            paused_sec, _ = compute_maintenance_pause(
                incident, incident.opened_at, incident.resolved_at or incident.closed_at, now=now
            )
            incident.sla_paused_total_seconds = paused_sec

        if is_human and actor is not None:
            IncidentService._record_responder_ack(incident, actor, now)

        incident.save(
            update_fields=[
                "status",
                "acknowledged_at",
                "acknowledged_by",
                "mitigated_at",
                "resolved_at",
                "resolved_by",
                "closed_at",
                "resolution_summary",
                "closed_by_system",
                "reopened_count",
                "sla_paused_total_seconds",
                "sla_response_breached_at",
                "sla_resolution_breached_at",
                "updated_at",
            ]
        )

        event_type = IncidentTimelineEvent.EventType.STATUS_CHANGED
        if reopened:
            event_type = IncidentTimelineEvent.EventType.REOPENED
        elif new_status == Incident.Status.RESOLVED:
            event_type = IncidentTimelineEvent.EventType.RESOLVED
        elif new_status == Incident.Status.CLOSED:
            event_type = IncidentTimelineEvent.EventType.CLOSED
        elif new_status == Incident.Status.MITIGATED:
            event_type = IncidentTimelineEvent.EventType.MITIGATED

        status_labels = {
            "open": "Abierto",
            "investigating": "Investigando",
            "identified": "Identificado",
            "mitigated": "Mitigado",
            "resolved": "Resuelto",
            "closed": "Cerrado",
        }
        old_lbl = status_labels.get(old_status, old_status)
        new_lbl = status_labels.get(new_status, new_status)
        description = (
            f"Incidente reabierto de {old_lbl} a {new_lbl}"
            if reopened
            else f"Estado actualizado de {old_lbl} a {new_lbl}"
        )

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=event_type,
            description=description,
            old_value=old_status,
            new_value=new_status,
            actor=actor,
            actor_name=actor_name,
            metadata=event_metadata,
        )

        if reopened:
            schedule_sla_checks(incident)

        IncidentService.invalidate_stats_cache(organization_id)
        if new_status == Incident.Status.RESOLVED:
            try:
                from .webhooks import emit_incident_webhook

                emit_incident_webhook(incident, "incident_resolved")
            except Exception:
                pass
        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def update_priority(incident_id, organization_id, new_priority, actor_name="Sistema", actor=None):
        """Update incident priority, recalculate open SLA targets, and record timeline event."""
        from .sla import apply_sla_targets, evaluate_incident_sla
        from .tasks import schedule_sla_checks

        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        old_priority = incident.priority

        if old_priority == new_priority:
            return incident

        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        old_resp = incident.sla_response_target_minutes
        old_res = incident.sla_resolution_target_minutes
        incident.priority = new_priority
        update_fields = ["priority", "updated_at"]
        metadata = {}

        if incident.status not in (Incident.Status.RESOLVED, Incident.Status.CLOSED):
            now = timezone.now()
            apply_sla_targets(incident)
            incident.sla_backfilled = False
            live_sla = evaluate_incident_sla(incident, now=now)
            if not incident.acknowledged_at and live_sla["response"]["status"] == "breached":
                if not incident.sla_response_breached_at:
                    incident.sla_response_breached_at = now
            elif not incident.acknowledged_at and live_sla["response"]["status"] != "breached":
                incident.sla_response_breached_at = None

            if live_sla["resolution"]["status"] == "breached":
                if not incident.sla_resolution_breached_at:
                    incident.sla_resolution_breached_at = now
            else:
                incident.sla_resolution_breached_at = None

            update_fields.extend(
                [
                    "sla_response_target_minutes",
                    "sla_resolution_target_minutes",
                    "sla_at_risk_threshold_pct",
                    "sla_response_due_at",
                    "sla_resolution_due_at",
                    "sla_response_breached_at",
                    "sla_resolution_breached_at",
                    "sla_backfilled",
                ]
            )
            metadata = {
                "old_sla_response_minutes": old_resp,
                "new_sla_response_minutes": incident.sla_response_target_minutes,
                "old_sla_resolution_minutes": old_res,
                "new_sla_resolution_minutes": incident.sla_resolution_target_minutes,
            }

        incident.save(update_fields=update_fields)

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.PRIORITY_CHANGED,
            description=f"Prioridad modificada de {old_priority} a {new_priority}",
            old_value=old_priority,
            new_value=new_priority,
            actor=actor,
            actor_name=actor_name,
            metadata=metadata,
        )

        if incident.status not in (Incident.Status.RESOLVED, Incident.Status.CLOSED):
            schedule_sla_checks(incident)

        IncidentService.invalidate_stats_cache(organization_id)
        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def assign_incident(
        incident_id,
        organization_id,
        user_id=None,
        team_id=None,
        actor_name="Sistema",
        clear_user=False,
        clear_team=False,
        actor=None,
    ):
        """Assign or unassign an incident to a team member (Responsable) and/or team."""
        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        fields_to_update = []
        descriptions = []

        should_clear_user = clear_user or user_id is False
        should_clear_team = clear_team or team_id is False

        if user_id and not should_clear_user:
            try:
                user = User.objects.get(id=user_id, organization_id=organization_id)
                user_name = user.get_full_name() or user.email
                incident.assigned_to = user
                incident.assigned_to_name = user_name
                fields_to_update.extend(["assigned_to", "assigned_to_name"])
                descriptions.append(f"Responsable asignado: {user_name}")
                IncidentService._sync_commander(incident, user, assigned_by=actor)
            except User.DoesNotExist:
                raise ValueError("Usuario no encontrado.")
        elif should_clear_user:
            if incident.assigned_to_id or incident.assigned_to_name:
                old_assignee = incident.assigned_to_name
                incident.assigned_to = None
                incident.assigned_to_name = ""
                fields_to_update.extend(["assigned_to", "assigned_to_name"])
                descriptions.append(f"Responsable removido (anterior: {old_assignee or 'ninguno'})")
                IncidentService._sync_commander(incident, None, assigned_by=actor)

        if team_id and not should_clear_team:
            from users.models import Team
            try:
                team = Team.objects.get(id=team_id, organization_id=organization_id)
                incident.assigned_team = team
                incident.assigned_team_name = team.name
                fields_to_update.extend(["assigned_team", "assigned_team_name"])
                descriptions.append(f"Equipo asignado: {team.name}")
            except Team.DoesNotExist:
                raise ValueError("Equipo no encontrado.")
        elif should_clear_team:
            if incident.assigned_team_id or incident.assigned_team_name:
                old_team = incident.assigned_team_name
                incident.assigned_team = None
                incident.assigned_team_name = ""
                fields_to_update.extend(["assigned_team", "assigned_team_name"])
                descriptions.append(f"Equipo removido (anterior: {old_team or 'ninguno'})")

        if fields_to_update:
            fields_to_update.append("updated_at")
            incident.save(update_fields=fields_to_update)
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ASSIGNED,
                description=" · ".join(descriptions) or "Asignación actualizada",
                actor=actor,
                actor_name=actor_name,
            )
            IncidentService.invalidate_stats_cache(organization_id)
            try:
                from .webhooks import emit_incident_webhook

                emit_incident_webhook(incident, "incident_assigned")
            except Exception:
                pass

        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def add_responder(incident_id, organization_id, user_id, role="responder", actor=None, actor_name="Sistema"):
        """Add or update a person assigned to an incident with role commander/responder/observer."""
        if role not in IncidentResponder.Role.values:
            raise ValueError("Rol inválido. Usa commander, responder u observer.")

        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        try:
            target_user = User.objects.get(id=user_id, organization_id=organization_id)
        except User.DoesNotExist:
            raise ValueError("Usuario no encontrado en la organización.") from None

        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        target_name = (target_user.get_full_name() or target_user.email)[:255]

        if role == IncidentResponder.Role.COMMANDER:
            IncidentService._sync_commander(incident, target_user, assigned_by=actor)
            incident.assigned_to = target_user
            incident.assigned_to_name = target_name
            incident.save(update_fields=["assigned_to", "assigned_to_name", "updated_at"])
        else:
            existing = IncidentResponder.objects.filter(incident=incident, user=target_user).first()
            if existing:
                was_commander = existing.role == IncidentResponder.Role.COMMANDER
                existing.role = role
                existing.user_name = target_name
                existing.save(update_fields=["role", "user_name", "updated_at"])
                if was_commander and incident.assigned_to_id == target_user.id:
                    incident.assigned_to = None
                    incident.assigned_to_name = ""
                    incident.save(update_fields=["assigned_to", "assigned_to_name", "updated_at"])
            else:
                IncidentResponder.objects.create(
                    incident=incident,
                    user=target_user,
                    user_name=target_name,
                    role=role,
                    assigned_by=actor,
                )

        role_labels = {
            "commander": "Responsable",
            "responder": "Participante",
            "observer": "Observador",
        }
        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.RESPONDER_ADDED,
            description=f"{target_name} asignado como {role_labels.get(role, role)}",
            new_value=role,
            actor=actor,
            actor_name=actor_name,
            metadata={"target_user_id": str(target_user.id), "role": role},
        )
        IncidentService.invalidate_stats_cache(organization_id)
        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def remove_responder(incident_id, organization_id, user_id, actor=None, actor_name="Sistema"):
        """Remove a responder from an incident (clearing assigned_to if they were commander)."""
        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        responder = IncidentResponder.objects.filter(incident=incident, user_id=user_id).first()
        if not responder:
            raise ValueError("Integrante no asignado a este incidente.")

        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        removed_name = responder.user_name or "Usuario eliminado"
        was_commander = responder.role == IncidentResponder.Role.COMMANDER
        responder.delete()

        if was_commander and str(incident.assigned_to_id or "") == str(user_id):
            incident.assigned_to = None
            incident.assigned_to_name = ""
            incident.save(update_fields=["assigned_to", "assigned_to_name", "updated_at"])

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.RESPONDER_REMOVED,
            description=f"{removed_name} removido del incidente",
            old_value=removed_name[:100],
            actor=actor,
            actor_name=actor_name,
            metadata={"target_user_id": str(user_id)},
        )
        IncidentService.invalidate_stats_cache(organization_id)
        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    def get_people_activity(incident) -> list[dict]:
        """Aggregate every assigned responder & human contributor: individual response time + actions."""
        responders = list(incident.responders.select_related("user").order_by("assigned_at"))
        events = list(incident.timeline_events.select_related("actor").order_by("occurred_at"))

        by_key: dict[str, dict] = {}
        name_to_key: dict[str, str] = {}

        for resp in responders:
            uid = str(resp.user_id) if resp.user_id else None
            display = (
                (resp.user.get_full_name() or resp.user.email)
                if resp.user
                else (resp.user_name or "Usuario eliminado")
            )
            key = f"u:{uid}" if uid else f"r:{resp.id}"
            resp_min = None
            response_basis = "assigned"
            effective_start = resp.assigned_at
            if (
                resp.acknowledged_at
                and resp.assigned_at
                and resp.assigned_by_id is not None
                and resp.assigned_by_id == resp.user_id
                and abs((resp.acknowledged_at - resp.assigned_at).total_seconds()) < 5
                and incident.opened_at
                and incident.opened_at < resp.assigned_at
            ):
                # Self-assigned at the moment of acknowledging an unassigned incident:
                # measure against incident opening rather than reporting a misleading 0 min.
                effective_start = incident.opened_at
                response_basis = "opened"
            if resp.acknowledged_at and effective_start:
                resp_min = round(
                    max(0.0, (resp.acknowledged_at - effective_start).total_seconds() / 60.0), 1
                )
            by_key[key] = {
                "user_id": uid,
                "name": display,
                "role": resp.role,
                "is_deleted_user": resp.user_id is None,
                "assigned_at": resp.assigned_at.isoformat() if resp.assigned_at else None,
                "first_action_at": resp.acknowledged_at.isoformat() if resp.acknowledged_at else None,
                "response_minutes": resp_min,
                "response_basis": response_basis,
                "notes_count": 0,
                "status_changes_count": 0,
                "rca_updates_count": 0,
                "total_actions": 0,
                "actions": [],
                "_assigned_dt": effective_start,
                "_first_dt": resp.acknowledged_at,
            }
            if display:
                name_to_key[display.strip().lower()] = key

        for ev in events:
            raw_name = (ev.actor_name or "").strip()
            if not ev.actor_id and (not raw_name or raw_name.lower() == "sistema"):
                continue

            uid = str(ev.actor_id) if ev.actor_id else None
            key = f"u:{uid}" if uid else name_to_key.get(raw_name.lower())
            if not key:
                key = f"n:{raw_name.lower() or 'deleted'}"
            if key not in by_key:
                display = (
                    (ev.actor.get_full_name() or ev.actor.email)
                    if ev.actor
                    else (raw_name or "Usuario eliminado")
                )
                by_key[key] = {
                    "user_id": uid,
                    "name": display,
                    "role": "contributor",
                    "is_deleted_user": uid is None and not raw_name,
                    "assigned_at": None,
                    "first_action_at": ev.occurred_at.isoformat() if ev.occurred_at else None,
                    "response_minutes": None,
                    "notes_count": 0,
                    "status_changes_count": 0,
                    "rca_updates_count": 0,
                    "total_actions": 0,
                    "actions": [],
                    "_assigned_dt": None,
                    "_first_dt": ev.occurred_at,
                }
                if display:
                    name_to_key[display.strip().lower()] = key

            entry = by_key[key]
            entry["total_actions"] += 1
            if ev.event_type == IncidentTimelineEvent.EventType.NOTE_ADDED:
                entry["notes_count"] += 1
            elif ev.event_type in (
                IncidentTimelineEvent.EventType.STATUS_CHANGED,
                IncidentTimelineEvent.EventType.ACKNOWLEDGED,
                IncidentTimelineEvent.EventType.MITIGATED,
                IncidentTimelineEvent.EventType.RESOLVED,
                IncidentTimelineEvent.EventType.CLOSED,
                IncidentTimelineEvent.EventType.REOPENED,
            ):
                entry["status_changes_count"] += 1
            elif ev.event_type == IncidentTimelineEvent.EventType.RCA_UPDATED:
                entry["rca_updates_count"] += 1

            # Track earliest human action for response timing if responder had not acked yet
            counts_as_response = ev.event_type in (
                IncidentTimelineEvent.EventType.ACKNOWLEDGED,
                IncidentTimelineEvent.EventType.NOTE_ADDED,
                IncidentTimelineEvent.EventType.STATUS_CHANGED,
                IncidentTimelineEvent.EventType.MITIGATED,
                IncidentTimelineEvent.EventType.RESOLVED,
            )
            if counts_as_response and ev.occurred_at:
                if entry["_first_dt"] is None or ev.occurred_at < entry["_first_dt"]:
                    entry["_first_dt"] = ev.occurred_at
                    entry["first_action_at"] = ev.occurred_at.isoformat()
                    if entry["_assigned_dt"] is not None:
                        entry["response_minutes"] = round(
                            max(0.0, (ev.occurred_at - entry["_assigned_dt"]).total_seconds() / 60.0),
                            1,
                        )

            entry["actions"].append(
                {
                    "id": str(ev.id),
                    "event_type": ev.event_type,
                    "description": ev.description,
                    "occurred_at": ev.occurred_at.isoformat() if ev.occurred_at else None,
                }
            )

        role_rank = {"commander": 0, "responder": 1, "observer": 2, "contributor": 3}
        result = []
        for item in by_key.values():
            item["actions"] = list(reversed(item["actions"]))[:30]
            item.pop("_assigned_dt", None)
            item.pop("_first_dt", None)
            result.append(item)
        result.sort(key=lambda x: (role_rank.get(x["role"], 9), -x["total_actions"], x["name"].lower()))
        return result

    @staticmethod
    @transaction.atomic
    def update_rca(
        incident_id,
        organization_id,
        root_cause="",
        resolution_summary="",
        preventive_actions="",
        actor_name="Sistema",
        actor=None,
    ):
        """Update Root Cause Analysis (RCA) and post-mortem notes."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email
        incident.root_cause = root_cause
        incident.resolution_summary = resolution_summary
        incident.preventive_actions = preventive_actions
        incident.save(
            update_fields=["root_cause", "resolution_summary", "preventive_actions", "updated_at"]
        )

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.RCA_UPDATED,
            description="Análisis de Causa Raíz (RCA) y Post-Mortem actualizado",
            actor=actor,
            actor_name=actor_name,
        )

        IncidentService.invalidate_stats_cache(organization_id)
        return IncidentService.get_incident(incident.id, organization_id)

    @staticmethod
    @transaction.atomic
    def add_alert(incident_id, alert_id, actor_name="Sistema", organization_id=None, actor=None):
        """Link an alert to an incident."""
        incident = Incident.objects.get(id=incident_id, **({'organization_id': organization_id} if organization_id else {}))
        from alerts.models import Alert
        alert = Alert.objects.filter(id=alert_id, organization_id=incident.organization_id).first()
        if not alert:
            raise ValueError('Alerta no encontrada en la organización.')
        incident_alert, created = IncidentAlert.objects.get_or_create(
            incident=incident,
            alert_id=alert_id,
        )

        if created:
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ALERT_ADDED,
                description=f"Alerta vinculada: {alert.title}",
                new_value=alert.title[:100],
                actor=actor,
                actor_name=actor_name,
            )
            IncidentService.invalidate_stats_cache(incident.organization_id)

        return incident_alert

    @staticmethod
    @transaction.atomic
    def add_note(incident_id, organization_id, note, actor_name="Sistema", actor=None, images=None):
        """Add a note (with optional image attachments) to the incident timeline."""
        from .attachments import (
            MAX_ATTACHMENTS_PER_INCIDENT,
            MAX_IMAGES_PER_NOTE,
            validate_uploaded_image,
        )
        from .models import IncidentAttachment

        clean_note = (note or "").strip()
        image_list = list(images or [])
        if not clean_note and not image_list:
            raise ValueError("Escribe una nota o adjunta al menos una imagen.")
        if len(image_list) > MAX_IMAGES_PER_NOTE:
            raise ValueError(f"Puedes adjuntar hasta {MAX_IMAGES_PER_NOTE} imágenes por nota.")

        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        if image_list:
            existing_count = IncidentAttachment.objects.filter(incident=incident).count()
            if existing_count + len(image_list) > MAX_ATTACHMENTS_PER_INCIDENT:
                raise ValueError(
                    f"Este incidente alcanzó el límite de {MAX_ATTACHMENTS_PER_INCIDENT} imágenes adjuntas."
                )

        validated_images = [validate_uploaded_image(img) for img in image_list]

        if actor is not None and actor_name == "Sistema":
            actor_name = actor.get_full_name() or actor.email

        now = timezone.now()
        is_human = actor is not None or bool(actor_name and actor_name.strip().lower() != "sistema")
        if is_human and not incident.acknowledged_at:
            incident.acknowledged_at = now
            if actor is not None:
                incident.acknowledged_by = actor
            incident.save(update_fields=["acknowledged_at", "acknowledged_by", "updated_at"])
            IncidentService.invalidate_stats_cache(organization_id)

        if is_human and actor is not None:
            IncidentService._record_responder_ack(incident, actor, now)

        description = clean_note or (
            "Imagen adjunta en bitácora"
            if len(validated_images) == 1
            else f"{len(validated_images)} imágenes adjuntas en bitácora"
        )
        event = IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.NOTE_ADDED,
            description=description,
            actor=actor,
            actor_name=actor_name,
        )

        for meta in validated_images:
            IncidentAttachment.objects.create(
                organization_id=organization_id,
                incident=incident,
                timeline_event=event,
                scope=IncidentAttachment.Scope.TIMELINE,
                file=meta["file"],
                original_filename=meta["original_filename"],
                content_type=meta["content_type"],
                size_bytes=meta["size_bytes"],
                width=meta["width"],
                height=meta["height"],
                uploaded_by=actor,
                uploaded_by_name=(actor_name or "")[:255],
            )

        return IncidentTimelineEvent.objects.prefetch_related("attachments").get(id=event.id)

    @staticmethod
    def get_timeline(incident_id, organization_id):
        """Return the full timeline of events for an incident ordered by newest first."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        return incident.timeline_events.prefetch_related("attachments").all().order_by("-occurred_at")

    @staticmethod
    def list_attachments(incident_id, organization_id, scope=None):
        """List all visual attachments for an incident (optionally filtered by scope)."""
        from .models import IncidentAttachment

        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        qs = IncidentAttachment.objects.filter(incident=incident, organization_id=organization_id)
        if scope in (IncidentAttachment.Scope.TIMELINE, IncidentAttachment.Scope.RCA):
            qs = qs.filter(scope=scope)
        return qs.order_by("created_at")

    @staticmethod
    @transaction.atomic
    def add_attachment(
        incident_id,
        organization_id,
        uploaded_file,
        *,
        scope="rca",
        caption="",
        timeline_event_id=None,
        actor=None,
    ):
        """Attach a validated image to an incident (RCA gallery or specific timeline event)."""
        from .attachments import MAX_ATTACHMENTS_PER_INCIDENT, validate_uploaded_image
        from .models import IncidentAttachment

        incident = Incident.objects.select_for_update().get(id=incident_id, organization_id=organization_id)
        existing_count = IncidentAttachment.objects.filter(incident=incident).count()
        if existing_count >= MAX_ATTACHMENTS_PER_INCIDENT:
            raise ValueError(
                f"Este incidente alcanzó el límite de {MAX_ATTACHMENTS_PER_INCIDENT} imágenes adjuntas."
            )

        clean_scope = (
            IncidentAttachment.Scope.TIMELINE
            if scope == IncidentAttachment.Scope.TIMELINE
            else IncidentAttachment.Scope.RCA
        )
        timeline_event = None
        if timeline_event_id:
            timeline_event = IncidentTimelineEvent.objects.get(
                id=timeline_event_id, incident=incident
            )
            clean_scope = IncidentAttachment.Scope.TIMELINE

        meta = validate_uploaded_image(uploaded_file)
        actor_name = (actor.get_full_name() or actor.email) if actor is not None else "Sistema"

        return IncidentAttachment.objects.create(
            organization_id=organization_id,
            incident=incident,
            timeline_event=timeline_event,
            scope=clean_scope,
            file=meta["file"],
            original_filename=meta["original_filename"],
            content_type=meta["content_type"],
            size_bytes=meta["size_bytes"],
            width=meta["width"],
            height=meta["height"],
            caption=(caption or "").strip()[:300],
            uploaded_by=actor,
            uploaded_by_name=actor_name[:255],
        )

    @staticmethod
    @transaction.atomic
    def delete_attachment(incident_id, organization_id, attachment_id):
        """Delete an attachment row and remove its stored file from disk."""
        from .models import IncidentAttachment

        att = IncidentAttachment.objects.select_for_update().get(
            id=attachment_id,
            incident_id=incident_id,
            organization_id=organization_id,
        )
        storage = att.file.storage if att.file else None
        file_name = att.file.name if att.file else None
        att.delete()
        if storage and file_name:
            try:
                storage.delete(file_name)
            except OSError:
                pass

    @staticmethod
    def get_linked_alerts(incident_id, organization_id):
        """Return all alerts linked to an incident."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        return incident.incident_alerts.all().order_by("-added_at")

    @staticmethod
    @transaction.atomic
    def delete_incident(incident_id, organization_id):
        """Delete an incident."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        incident.delete()
        IncidentService.invalidate_stats_cache(organization_id)

    @staticmethod
    @transaction.atomic
    def bulk_action(organization_id, action, incident_ids, **kwargs):
        """Execute an atomic bulk action on multiple incidents."""
        qs = Incident.objects.filter(id__in=incident_ids, organization_id=organization_id)
        actor_name = kwargs.get("actor_name", "Operador")

        if action == "status":
            new_status = kwargs.get("status")
            if not new_status:
                raise ValueError("Se requiere 'status' para cambio de estado.")

            count = 0
            for incident in qs:
                IncidentService.update_status(
                    incident.id, organization_id, new_status, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes actualizados a {new_status}."}

        elif action == "priority":
            new_priority = kwargs.get("priority")
            if not new_priority:
                raise ValueError("Se requiere 'priority' para cambio de prioridad.")

            count = 0
            for incident in qs:
                IncidentService.update_priority(
                    incident.id, organization_id, new_priority, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes cambiados a prioridad {new_priority}."}

        elif action == "assign":
            user_id = kwargs.get("user_id")
            count = 0
            for incident in qs:
                IncidentService.assign_incident(
                    incident.id, organization_id, user_id=user_id, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes reasignados."}

        elif action == "delete":
            count = qs.count()
            qs.delete()
            IncidentService.invalidate_stats_cache(organization_id)
            return {"deleted": count, "message": f"{count} incidentes eliminados."}

        else:
            raise ValueError(f"Acción '{action}' no soportada.")

    @staticmethod
    def get_sla_policy(organization_id):
        """Return ordered SLA policy rules (P1..P4) for an organization."""
        from .sla import get_policy_list

        return get_policy_list(organization_id)

    @staticmethod
    @transaction.atomic
    def update_sla_policy(organization_id, rules):
        """Upsert per-priority SLA rules for an organization (never alters open incidents)."""
        from .models import IncidentSLAPolicy
        from .sla import get_policy_list

        for rule in rules:
            IncidentSLAPolicy.objects.update_or_create(
                organization_id=organization_id,
                priority=rule["priority"],
                defaults={
                    "response_target_minutes": int(rule["response_target_minutes"]),
                    "resolution_target_minutes": int(rule["resolution_target_minutes"]),
                    "at_risk_threshold_pct": int(rule.get("at_risk_threshold_pct", 80)),
                    "calendar": rule.get("calendar") or "24x7",
                    "enabled": bool(rule.get("enabled", True)),
                },
            )
        return get_policy_list(organization_id)

    @staticmethod
    def get_stats(organization_id, date_from=None, date_to=None):
        """Calculate real-time operational metrics, MTTA/MTTR and real SLA compliance."""
        from django.core.cache import cache
        from .sla import evaluate_incident_sla, preload_maintenance_windows

        use_cache = date_from is None and date_to is None
        cache_key = f"incidents_stats_{organization_id}"
        if use_cache:
            cached = cache.get(cache_key)
            if cached is not None:
                return cached

        qs = Incident.objects.filter(organization_id=organization_id)
        if date_from is not None:
            qs = qs.filter(opened_at__gte=date_from)
        if date_to is not None:
            qs = qs.filter(opened_at__lte=date_to)

        incidents = list(qs)
        total = len(incidents)
        now = timezone.now()
        min_opened = min((i.opened_at for i in incidents if i.opened_at), default=None)
        windows = (
            preload_maintenance_windows(organization_id, min_start=min_opened)
            if incidents
            else []
        )

        counts = {
            "open": 0,
            "investigating": 0,
            "identified": 0,
            "mitigated": 0,
            "resolved": 0,
            "closed": 0,
        }
        active_critical = 0
        unassigned_active = 0
        closed_by_system_count = 0

        mtta_values = []
        mttr_values = []
        explicit_resp_met = 0

        resolved_within_sla = 0
        resolved_partial_sla = 0
        resolved_outside_sla = 0
        resolved_res_met = 0
        resolved_real_total = 0
        resolved_real_within = 0
        resolved_estimated_count = 0

        active_sla_breached = 0
        active_sla_at_risk = 0
        active_sla_paused = 0

        for inc in incidents:
            if inc.status in counts:
                counts[inc.status] += 1
            is_terminal = inc.status in (Incident.Status.RESOLVED, Incident.Status.CLOSED)
            if not is_terminal:
                if inc.priority == Incident.Priority.CRITICAL:
                    active_critical += 1
                if not inc.assigned_to_id and not inc.assigned_team_id:
                    unassigned_active += 1
            if inc.closed_by_system:
                closed_by_system_count += 1

            sla = evaluate_incident_sla(inc, now=now, maintenance_windows=windows)
            has_explicit_ack = bool(inc.acknowledged_at) and not bool(sla["response"].get("is_implicit"))
            if has_explicit_ack:
                mtta_values.append(sla["response"]["actual_minutes"])
                if sla["response"]["status"] == "met":
                    explicit_resp_met += 1

            if is_terminal:
                mttr_values.append(sla["resolution"]["actual_minutes"])
                if sla["is_estimated"]:
                    resolved_estimated_count += 1
                else:
                    resolved_real_total += 1
                    if sla["overall_status"] == "met":
                        resolved_real_within += 1

                if sla["overall_status"] == "met":
                    resolved_within_sla += 1
                elif sla["overall_status"] == "partial":
                    resolved_partial_sla += 1
                else:
                    resolved_outside_sla += 1

                if sla["resolution"]["status"] == "met":
                    resolved_res_met += 1
            else:
                if sla["overall_status"] == "breached":
                    active_sla_breached += 1
                elif sla["overall_status"] == "at_risk":
                    active_sla_at_risk += 1
                elif sla["overall_status"] == "paused":
                    active_sla_paused += 1

        from statistics import median

        in_progress = counts["open"] + counts["investigating"] + counts["identified"] + counts["mitigated"]
        completed = counts["resolved"] + counts["closed"]
        resolution_rate = round((completed / total) * 100.0, 1) if total > 0 else None

        avg_mttr = round(sum(mttr_values) / len(mttr_values), 1) if mttr_values else None
        median_mttr = round(float(median(mttr_values)), 1) if mttr_values else None
        avg_mtta = round(sum(mtta_values) / len(mtta_values), 1) if mtta_values else None
        median_mtta = round(float(median(mtta_values)), 1) if mtta_values else None

        # Never invent a compliance number when 0 resolved incidents exist.
        if resolved_real_total > 0:
            sla_compliance_rate = round((resolved_real_within / resolved_real_total) * 100.0, 1)
            sla_compliance_estimated_only = False
        elif completed > 0:
            sla_compliance_rate = round((resolved_within_sla / completed) * 100.0, 1)
            sla_compliance_estimated_only = True
        else:
            sla_compliance_rate = None
            sla_compliance_estimated_only = False

        # Response SLA compliance ONLY over incidents with measurable explicit response (never contradicts MTTA "—")
        response_sla_rate = round((explicit_resp_met / len(mtta_values)) * 100.0, 1) if mtta_values else None
        resolution_sla_rate = round((resolved_res_met / completed) * 100.0, 1) if completed > 0 else None

        result = {
            "total": total,
            "open_count": counts["open"],
            "investigating_count": counts["investigating"],
            "identified_count": counts["identified"],
            "in_progress_count": in_progress,
            "in_mitigation": counts["mitigated"],
            "mitigated_count": counts["mitigated"],
            "resolved_only_count": counts["resolved"],
            "closed_only_count": counts["closed"],
            "resolved_count": completed,
            "active_critical": active_critical,
            "critical_incidents": active_critical,
            "unassigned_active_count": unassigned_active,
            "closed_by_system_count": closed_by_system_count,
            "resolution_rate": resolution_rate,
            "avg_mttr_minutes": avg_mttr,
            "median_mttr_minutes": median_mttr,
            "mttr_sample_size": len(mttr_values),
            "avg_mtta_minutes": avg_mtta,
            "median_mtta_minutes": median_mtta,
            "mtta_sample_size": len(mtta_values),
            "sla_compliance_rate": sla_compliance_rate,
            "sla_compliance_estimated_only": sla_compliance_estimated_only,
            "sla_estimated_resolved_count": resolved_estimated_count,
            "sla_real_resolved_count": resolved_real_total,
            "response_sla_compliance_rate": response_sla_rate,
            "resolution_sla_compliance_rate": resolution_sla_rate,
            "resolved_within_sla_count": resolved_within_sla,
            "resolved_partial_sla_count": resolved_partial_sla,
            "resolved_outside_sla_count": resolved_outside_sla,
            "active_sla_breached_count": active_sla_breached,
            "active_sla_at_risk_count": active_sla_at_risk,
            "active_sla_paused_count": active_sla_paused,
        }
        if use_cache:
            cache.set(cache_key, result, timeout=15)
        return result
