"""Dashboard Facade Service: combines classifier, time-series, events, and global context with 30s Redis cache."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

from django.core.cache import cache
from django.db.models import Max
from django.utils import timezone
from django_celery_beat.models import PeriodicTask

from api_checks.models import APICheckResult
from monitoring.models import MonitoringCheck
from notifications.models import NotificationChannel
from organizations.models import Organization

from .classifier import MODULE_ORDER, SEVERITY_RANK, ClassifiedResource, classify_organization_resources
from .events import (
    build_recent_changes,
    build_upcoming_expirations,
    get_latest_real_dns_change_ms,
)
from .timeseries import RANGE_CONFIG, build_dashboard_timeseries

CACHE_TTL_SECONDS = 30
VALID_MODULES = {key for key, _, _ in MODULE_ORDER}


def _epoch_ms(dt) -> int | None:
    if dt is None:
        return None
    return int(dt.timestamp() * 1000)


def _scheduler_health(organization_id, has_active_uptime_or_api: bool, now) -> dict[str, Any]:
    """Distinguish between Beat scheduler stopped vs Celery worker stopped."""
    beat_last_run = PeriodicTask.objects.filter(
        enabled=True,
        task__in=["monitoring.check_all", "api_checks.run_all", "alerts.evaluate_rules"],
    ).aggregate(last=Max("last_run_at"))["last"]

    last_uptime = MonitoringCheck.objects.filter(target__organization_id=organization_id).aggregate(
        last=Max("checked_at")
    )["last"]
    last_api = APICheckResult.objects.filter(target__organization_id=organization_id).aggregate(
        last=Max("checked_at")
    )["last"]
    latest_check = max([d for d in (last_uptime, last_api) if d is not None], default=None)

    beat_stale = beat_last_run is not None and (now - beat_last_run) > timedelta(minutes=5)
    worker_stale = (
        has_active_uptime_or_api
        and not beat_stale
        and latest_check is not None
        and (now - latest_check) > timedelta(minutes=15)
    )

    if beat_stale:
        return {
            "state": "beat_stopped",
            "stopped_since": _epoch_ms(beat_last_run),
            "scheduler_last_beat": _epoch_ms(beat_last_run),
            "last_check_at": _epoch_ms(latest_check),
            "reason": "El planificador (Beat) dejó de ejecutarse",
        }
    if worker_stale:
        return {
            "state": "worker_stopped",
            "stopped_since": _epoch_ms(latest_check),
            "scheduler_last_beat": _epoch_ms(beat_last_run),
            "last_check_at": _epoch_ms(latest_check),
            "reason": "El planificador corre, pero el worker no está guardando checks",
        }
    return {
        "state": "ok",
        "stopped_since": None,
        "scheduler_last_beat": _epoch_ms(beat_last_run),
        "last_check_at": _epoch_ms(latest_check),
        "reason": None,
    }


def _module_preventive_subtitle(
    key: str,
    items: list[ClassifiedResource],
    ts_data: dict[str, Any],
    latest_real_dns_change_ms: int | None = None,
) -> tuple[str, str]:
    """Return (subtitle_text, tone) — worst issue if any, else real preventive metric."""
    down = [r for r in items if r.state == "down"]
    degraded = [r for r in items if r.state == "degraded"]
    no_data = [r for r in items if r.state == "no_data"]

    if not items:
        return "Agregar", "empty"

    if down:
        n = len(down)
        return (f"{n} {'caído' if n == 1 else 'caídos'}", "down")
    if degraded:
        n = len(degraded)
        return (f"{n} {'requiere atención' if n == 1 else 'requieren atención'}", "degraded")
    if no_data:
        n = len(no_data)
        return (f"{n} sin datos", "no_data")

    # All healthy -> show real preventive metric (never "Sin pendientes")
    if key == "uptime":
        p95 = ts_data.get("p95_by_module", {}).get("uptime")
        return (f"p95 {round(p95)} ms" if p95 is not None else "sin muestra en rango", "healthy")
    if key == "api":
        rate = ts_data.get("api_success_rate")
        return (f"tasa de éxito {round(rate)} %" if rate is not None else "sin muestra en rango", "healthy")
    if key == "ssl":
        days_list = [r.meta.get("days_remaining") for r in items if r.meta.get("days_remaining") is not None]
        if days_list:
            return (f"próximo vence en {min(days_list)} d", "healthy")
        return ("certificados vigentes", "healthy")
    if key == "dns":
        # Use exact same non-rotating DNS change source as Cambios recientes
        if latest_real_dns_change_ms:
            age_sec = max(0, int(timezone.now().timestamp() - latest_real_dns_change_ms / 1000))
            if age_sec < 3600:
                age_txt = f"hace {max(1, age_sec // 60)} min"
            elif age_sec < 86400:
                age_txt = f"hace {age_sec // 3600} h"
            else:
                age_txt = f"hace {age_sec // 86400} d"
            return (f"último cambio {age_txt}", "healthy")
        return ("sin cambios recientes", "healthy")
    if key == "domain":
        days_list = [r.meta.get("days_remaining") for r in items if r.meta.get("days_remaining") is not None]
        if days_list:
            return (f"próximo vence en {min(days_list)} d", "healthy")
        return ("dominios vigentes", "healthy")
    if key == "security":
        scores = [r.meta.get("score") for r in items if r.meta.get("score") is not None]
        if scores:
            return (f"nota media {round(sum(scores) / len(scores))}/100", "healthy")
        return ("sin nota", "healthy")
    if key == "guardian":
        online = sum(1 for r in items if r.meta.get("is_online"))
        return (f"{online} {'conectado' if online == 1 else 'conectados'}", "healthy")
    return ("operativo", "healthy")


def _group_attention_items(items: list[ClassifiedResource]) -> list[dict[str, Any]]:
    """Order by impact DESC, severity ASC, oldest state_since first; group identical root causes."""
    # Only down, degraded, and actionable no_data (e.g. .gt domain without date or disconnected guardian)
    actionable = [
        r
        for r in items
        if r.state in ("down", "degraded", "no_data")
    ]
    actionable.sort(
        key=lambda r: (
            1 if r.acknowledged else 0,
            -r.impact,
            SEVERITY_RANK.get(r.state, 9),
            r.state_since if r.state_since is not None else (r.last_check_at or 0),
        )
    )

    by_group: dict[str, list[ClassifiedResource]] = defaultdict(list)
    ordered_keys: list[str] = []
    for r in actionable:
        gk = r.group_key or f"{r.module}:{r.id}"
        if gk not in by_group:
            ordered_keys.append(gk)
        by_group[gk].append(r)

    result: list[dict[str, Any]] = []
    for gk in ordered_keys:
        group = by_group[gk]
        lead = group[0].to_dict()
        lead["group_count"] = len(group)
        if len(group) > 1:
            lead["grouped_names"] = [g.name for g in group]
            lead["impact"] = sum(g.impact for g in group)
        result.append(lead)
    return result


def build_dashboard_payload(
    organization_id,
    range_key: str = "6h",
    module_filter: str | None = None,
    bypass_cache: bool = False,
) -> dict[str, Any]:
    """Build the single unified dashboard response for GET /api/v1/dashboard/."""
    if range_key not in RANGE_CONFIG:
        range_key = "6h"
    mod = (module_filter or "").strip().lower() or None
    if mod and mod not in VALID_MODULES:
        mod = None

    cache_key = f"dashboard_v1:{organization_id}:{range_key}:{mod or 'all'}"
    if not bypass_cache:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    now = timezone.now()
    classified = classify_organization_resources(organization_id, now=now)
    resources: list[ClassifiedResource] = classified["resources"]
    orphan_incidents = classified["orphan_open_incidents"]

    ts_data = build_dashboard_timeseries(
        organization_id=organization_id,
        range_key=range_key,
        module_filter=mod,
        now=now,
    )

    # Active resources (paused & maintenance excluded from Health denominator)
    active_resources = [r for r in resources if r.state not in ("paused", "maintenance")]
    healthy_count = sum(1 for r in active_resources if r.state == "healthy")
    degraded_count = sum(1 for r in active_resources if r.state == "degraded")
    down_count = sum(1 for r in active_resources if r.state == "down")
    no_data_count = sum(1 for r in active_resources if r.state == "no_data")
    paused_count = sum(1 for r in resources if r.state == "paused")
    maintenance_count = sum(1 for r in resources if r.state == "maintenance")

    # Attention list (filtered by module if selected)
    scoped_resources = [r for r in resources if (mod is None or r.module == mod)]
    attention_all = _group_attention_items(scoped_resources)

    # Include open incidents whose underlying resource is currently healthy/deleted
    # so "Pendientes" KPI and "Necesita atención" never contradict each other.
    res_map = classified.get("resource_by_target_key") or {}
    if mod is None:
        from common.dashboard.events import _humanize_incident

        for inc in orphan_incidents:
            has_linked_alerts = bool(inc.incident_alerts.all())
            origin = "automatic" if has_linked_alerts else "manual"
            inc_state = "down" if inc.priority == "critical" else "degraded"
            is_acked = inc.status == "investigating" or bool(getattr(inc, "acknowledged_at", None))
            linked_res = res_map.get((inc.target_type, str(inc.target_id))) if inc.target_id else None
            res_name, reason_es, _badge, _raw = _humanize_incident(inc)
            attention_all.append(
                {
                    "id": str(inc.id),
                    "module": "incident",
                    "name": res_name,
                    "host": linked_res.host if linked_res else "",
                    "is_stale": False,
                    "state": inc_state,
                    "state_reason": reason_es or "incidente abierto",
                    "state_since": _epoch_ms(inc.opened_at),
                    "last_check_at": None,
                    "cadence_seconds": 0,
                    "impact": 1,
                    "acknowledged": is_acked,
                    "acknowledged_by": (
                        inc.assigned_to_name
                        or (
                            (inc.assigned_to.get_full_name() or inc.assigned_to.email)
                            if getattr(inc, "assigned_to", None)
                            else None
                        )
                    ),
                    "alert_id": None,
                    "incident_id": str(inc.id),
                    "incident_origin": origin,
                    "incident_title": inc.title,
                    "link": f"/incidents?id={inc.id}",
                    "can_scan": False,
                    "group_key": f"incident:{inc.id}",
                    "group_count": 1,
                }
            )

    # Pending KPI (global, derived from the exact same classified set so numbers never contradict)
    unhealthy_all = [r for r in active_resources if r.state in ("down", "degraded")]
    unhealthy_unacked = [r for r in unhealthy_all if not r.acknowledged]
    acknowledged_count = sum(1 for r in unhealthy_all if r.acknowledged)
    unacked_orphans = [
        inc for inc in orphan_incidents
        if not (inc.status == "investigating" or bool(getattr(inc, "acknowledged_at", None)))
    ]
    acked_orphans = len(orphan_incidents) - len(unacked_orphans)
    with_incident_count = sum(1 for r in unhealthy_unacked if r.incident_id) + len(unacked_orphans)
    pending_total = len(unhealthy_unacked) + len(unacked_orphans)
    pending_acknowledged = acknowledged_count + acked_orphans

    # Module strip (7 cards in menu order)
    by_mod: dict[str, list[ClassifiedResource]] = defaultdict(list)
    for r in resources:
        by_mod[r.module].append(r)

    latest_real_dns_change_ms = get_latest_real_dns_change_ms(organization_id)
    modules_payload = []
    for key, label, path in MODULE_ORDER:
        m_items = [r for r in by_mod.get(key, []) if r.state not in ("paused", "maintenance")]
        subtitle, tone = _module_preventive_subtitle(
            key,
            m_items,
            ts_data,
            latest_real_dns_change_ms=latest_real_dns_change_ms if key == "dns" else None,
        )
        modules_payload.append(
            {
                "key": key,
                "label": label,
                "path": path,
                "healthy": sum(1 for r in m_items if r.state == "healthy"),
                "degraded": sum(1 for r in m_items if r.state == "degraded"),
                "down": sum(1 for r in m_items if r.state == "down"),
                "no_data": sum(1 for r in m_items if r.state == "no_data"),
                "total": len(m_items),
                "subtitle": subtitle,
                "tone": tone,
            }
        )

    # Global context (destinations, scheduler health, plan tier — Starter/Pro/Business only)
    destinations_count = NotificationChannel.objects.filter(
        organization_id=organization_id, enabled=True
    ).count()
    has_active_uptime_or_api = any(
        r.module in ("uptime", "api") and r.state not in ("paused", "maintenance")
        for r in resources
    )
    sched = _scheduler_health(organization_id, has_active_uptime_or_api, now)

    org = Organization.objects.only("plan_tier", "beta_managed").get(id=organization_id)
    public_tier = org.plan_tier if org.plan_tier in ("free", "pro", "business") else "business"

    # Header derived status (strict priority order)
    if sched["state"] != "ok":
        overall_status = "stopped"
    elif down_count > 0:
        overall_status = "attention"
    elif degraded_count > 0:
        overall_status = "degraded"
    elif len(active_resources) == 0:
        overall_status = "empty"
    else:
        overall_status = "operational"

    changes = build_recent_changes(
        organization_id,
        module_filter=mod,
        range_key=range_key,
        limit=6,
        now=now,
        resources=resources,
        stopped_gaps=ts_data["stopped_gaps"],
    )
    expiring = build_upcoming_expirations(
        organization_id=organization_id,
        ssl_warning_days=classified["ssl_thresholds"]["warning_days"],
        domain_warning_days=classified["domain_thresholds"]["warning_days"],
        now=now,
    )

    cov_pct = ts_data["coverage_pct"]
    if ts_data["availability"] is None:
        avail_status = "none"
    elif cov_pct is not None and cov_pct < 50.0:
        avail_status = "insufficient"
    elif cov_pct is not None and cov_pct < 95.0:
        avail_status = "partial"
    else:
        avail_status = "ok"

    payload = {
        "generated_at": _epoch_ms(now),
        "range": range_key,
        "module_filter": mod,
        "status": overall_status,
        "kpis": {
            "healthy": healthy_count,
            "degraded": degraded_count,
            "down": down_count,
            "no_data": no_data_count,
            "paused": paused_count,
            "maintenance": maintenance_count,
            "total": len(active_resources),
            "total_all": len(resources),
            "availability": ts_data["availability"],
            "availability_status": avail_status,
            "downtime_min": ts_data["downtime_min"],
            "downtime_resources": ts_data["downtime_resources"],
            "coverage_pct": cov_pct,
            "p50_ms": ts_data["p50_ms"],
            "p95_ms": ts_data["p95_ms"],
            "p95_prev_ms": ts_data["p95_prev_ms"],
            "p95_delta_pct": ts_data["p95_delta_pct"],
            "latency_n": ts_data["latency_n"],
            "p95_by_module": ts_data["p95_by_module"],
            "pending": pending_total,
            "pending_with_incident": with_incident_count,
            "pending_acknowledged": pending_acknowledged,
        },
        "modules": modules_payload,
        "attention": attention_all,
        "changes": changes,
        "series": ts_data["series"],
        "bucket_seconds": ts_data["bucket_seconds"],
        "latency_limit_ms": ts_data["latency_limit_ms"],
        "expiring": expiring["items"],
        "next_expiring_beyond_90d": expiring["next_beyond_90d"],
        "context": {
            "timezone": "UTC",
            "has_destinations": destinations_count > 0,
            "destinations_count": destinations_count,
            "scheduler_state": sched["state"],
            "scheduler_reason": sched["reason"],
            "scheduler_stopped_since": sched["stopped_since"],
            "scheduler_last_beat": sched["scheduler_last_beat"],
            "last_check_at": sched["last_check_at"],
            "primary_stopped_gap": ts_data["primary_stopped_gap"],
            "stopped_gaps": ts_data["stopped_gaps"],
            "changes_scope": range_key,
            "plan_tier": public_tier,
            "allowed_ranges": ["1h", "6h", "24h", "7d"],
        },
    }

    cache.set(cache_key, payload, CACHE_TTL_SECONDS)
    return payload


def invalidate_dashboard_cache(organization_id) -> None:
    """Clear cached dashboard payloads for an organization after acknowledge/incident actions."""
    for r in RANGE_CONFIG:
        cache.delete(f"dashboard_v1:{organization_id}:{r}:all")
        for mod in VALID_MODULES:
            cache.delete(f"dashboard_v1:{organization_id}:{r}:{mod}")
