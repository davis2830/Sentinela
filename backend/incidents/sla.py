"""Deterministic Incident SLA policy and evaluation engine (UTC-safe, maintenance-aware)."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from django.utils import timezone

PRIORITY_ORDER = ("critical", "high", "medium", "low")

DEFAULT_SLA_POLICY: dict[str, dict[str, Any]] = {
    "critical": {
        "priority": "critical",
        "response_target_minutes": 15,
        "resolution_target_minutes": 60,
        "at_risk_threshold_pct": 80,
        "calendar": "24x7",
        "enabled": True,
    },
    "high": {
        "priority": "high",
        "response_target_minutes": 30,
        "resolution_target_minutes": 240,
        "at_risk_threshold_pct": 80,
        "calendar": "24x7",
        "enabled": True,
    },
    "medium": {
        "priority": "medium",
        "response_target_minutes": 60,
        "resolution_target_minutes": 480,
        "at_risk_threshold_pct": 80,
        "calendar": "24x7",
        "enabled": True,
    },
    "low": {
        "priority": "low",
        "response_target_minutes": 240,
        "resolution_target_minutes": 4320,  # 72 hours (avoids weekend/night breaches under 24x7)
        "at_risk_threshold_pct": 80,
        "calendar": "24x7",
        "enabled": True,
    },
}

AT_RISK_MIN_LEAD_SECONDS = 120  # 2 minutes before deadline, whichever comes first with threshold %


def format_duration_es(total_minutes: int | float | None) -> str:
    """Format a minute count into compact Spanish units (e.g. '9 d 1 h', '2 h 15 min', '12 min')."""
    if total_minutes is None:
        return "—"
    mins = max(0, int(round(total_minutes)))
    if mins < 60:
        return f"{mins} min"
    hours = mins // 60
    rem_mins = mins % 60
    if hours < 24:
        return f"{hours} h {rem_mins} min" if rem_mins else f"{hours} h"
    days = hours // 24
    rem_hours = hours % 24
    return f"{days} d {rem_hours} h" if rem_hours else f"{days} d"


def get_policy_map(organization_id) -> dict[str, dict[str, Any]]:
    """Return effective SLA rules per priority for an organization, merging custom DB rows with defaults."""
    from .models import IncidentSLAPolicy

    custom_rows = {
        row.priority: row
        for row in IncidentSLAPolicy.objects.filter(organization_id=organization_id)
    }
    policy: dict[str, dict[str, Any]] = {}
    for prio in PRIORITY_ORDER:
        row = custom_rows.get(prio)
        if row is not None:
            policy[prio] = {
                "priority": prio,
                "response_target_minutes": int(row.response_target_minutes),
                "resolution_target_minutes": int(row.resolution_target_minutes),
                "at_risk_threshold_pct": int(row.at_risk_threshold_pct),
                "calendar": row.calendar or "24x7",
                "enabled": bool(row.enabled),
                "is_custom": True,
            }
        else:
            policy[prio] = {**DEFAULT_SLA_POLICY[prio], "is_custom": False}
    return policy


def get_policy_list(organization_id) -> list[dict[str, Any]]:
    """Ordered list of SLA rules P1..P4 for API responses."""
    pmap = get_policy_map(organization_id)
    return [pmap[p] for p in PRIORITY_ORDER]


def apply_sla_targets(incident, policy_map: dict[str, dict[str, Any]] | None = None, *, base_time=None) -> None:
    """Snapshot effective SLA targets and due timestamps onto an incident (in-memory, caller saves)."""
    pmap = policy_map or get_policy_map(incident.organization_id)
    rule = pmap.get(incident.priority) or DEFAULT_SLA_POLICY["medium"]
    anchor = base_time or incident.opened_at or timezone.now()
    paused_delta = timedelta(seconds=int(incident.sla_paused_total_seconds or 0))

    resp_min = int(rule["response_target_minutes"])
    res_min = int(rule["resolution_target_minutes"])
    threshold = int(rule.get("at_risk_threshold_pct", 80))

    incident.sla_response_target_minutes = resp_min
    incident.sla_resolution_target_minutes = res_min
    incident.sla_at_risk_threshold_pct = threshold
    incident.sla_response_due_at = anchor + timedelta(minutes=resp_min) + paused_delta
    incident.sla_resolution_due_at = anchor + timedelta(minutes=res_min) + paused_delta


def preload_maintenance_windows(organization_id, min_start: datetime | None = None) -> list[Any]:
    """Batch-load SLA-excluding maintenance windows for an organization (2 DB queries total)."""
    from maintenance.models import MaintenanceWindow

    qs = (
        MaintenanceWindow.objects.filter(
            organization_id=organization_id,
            exclude_from_sla=True,
        )
        .exclude(status=MaintenanceWindow.Status.CANCELLED)
        .prefetch_related("targets")
    )
    if min_start is not None:
        qs = qs.filter(end_time__gte=min_start)
    return list(qs)


def _window_matches_incident(window, target_type: str, target_id) -> bool:
    if not target_type or not target_id:
        return False
    tid_str = str(target_id)
    targets = list(window.targets.all())
    if not targets:
        return False
    for wt in targets:
        if wt.target_type == "all":
            return True
        if wt.target_type == target_type and str(wt.target_id or "") == tid_str:
            return True
    return False


def _merge_intervals(intervals: list[tuple[datetime, datetime]]) -> list[tuple[datetime, datetime]]:
    if not intervals:
        return []
    ordered = sorted(intervals, key=lambda pair: pair[0])
    merged = [ordered[0]]
    for start, end in ordered[1:]:
        prev_start, prev_end = merged[-1]
        if start <= prev_end:
            merged[-1] = (prev_start, max(prev_end, end))
        else:
            merged.append((start, end))
    return merged


def compute_maintenance_pause(
    incident,
    start_dt: datetime,
    end_dt: datetime,
    *,
    now: datetime | None = None,
    maintenance_windows: list[Any] | None = None,
) -> tuple[int, bool]:
    """Compute exact overlapped maintenance seconds in [start_dt, end_dt] and whether paused right now."""
    if not start_dt or not end_dt or end_dt <= start_dt:
        return 0, False
    if not incident.target_type or not incident.target_id:
        return 0, False

    windows = (
        maintenance_windows
        if maintenance_windows is not None
        else preload_maintenance_windows(incident.organization_id, min_start=start_dt)
    )
    if not windows:
        return 0, False

    now_ref = now or timezone.now()
    overlaps: list[tuple[datetime, datetime]] = []
    currently_paused = False

    for w in windows:
        if not _window_matches_incident(w, incident.target_type, incident.target_id):
            continue
        w_start = w.start_time
        w_end = w.end_time
        if w_start and w_end and w_end > w_start:
            ov_start = max(start_dt, w_start)
            ov_end = min(end_dt, w_end)
            if ov_end > ov_start:
                overlaps.append((ov_start, ov_end))
        if w.is_currently_active(at_time=now_ref):
            currently_paused = True

    merged = _merge_intervals(overlaps)
    total_sec = sum(int((e - s).total_seconds()) for s, e in merged)
    return max(0, total_sec), currently_paused


def _evaluate_single_metric(
    *,
    target_minutes: int,
    threshold_pct: int,
    elapsed_seconds: float,
    finalized: bool,
    due_at: datetime | None,
    breached_at: datetime | None,
    is_paused: bool,
) -> dict[str, Any]:
    target_sec = max(60, int(target_minutes) * 60)
    elapsed_sec = max(0.0, float(elapsed_seconds))
    actual_minutes = round(elapsed_sec / 60.0, 1)
    remaining_sec = target_sec - elapsed_sec
    remaining_minutes = round(remaining_sec / 60.0, 1)
    overdue_minutes = max(0, int(round((elapsed_sec - target_sec) / 60.0))) if elapsed_sec > target_sec else 0
    elapsed_pct = round(min(999.0, (elapsed_sec / target_sec) * 100.0), 1)

    if finalized:
        status = "met" if elapsed_sec <= target_sec else "breached"
    else:
        if elapsed_sec > target_sec:
            status = "breached"
        else:
            pct_trigger = elapsed_sec >= (target_sec * (threshold_pct / 100.0))
            lead_trigger = remaining_sec <= AT_RISK_MIN_LEAD_SECONDS
            status = "at_risk" if (pct_trigger or lead_trigger) else "on_track"

    return {
        "target_minutes": int(target_minutes),
        "actual_minutes": actual_minutes if finalized else round(elapsed_sec / 60.0, 1),
        "remaining_minutes": 0.0 if finalized else remaining_minutes,
        "overdue_minutes": overdue_minutes,
        "elapsed_pct": elapsed_pct,
        "due_at": due_at.isoformat() if due_at else None,
        "breached_at": breached_at.isoformat() if breached_at else None,
        "status": status,
        "is_paused": is_paused and not finalized,
    }


def evaluate_incident_sla(
    incident,
    *,
    now: datetime | None = None,
    maintenance_windows: list[Any] | None = None,
) -> dict[str, Any]:
    """Evaluate real-time or finalized SLA compliance for an incident.

    Asymmetric verdict on resolved/closed incidents:
      - met: both response AND resolution met target.
      - partial: resolution met target, response was late (alerting/notice issue, not capacity).
      - breached: resolution breached target (even if response met target).
    """
    now = now or timezone.now()
    opened_at = incident.opened_at or now
    default_rule = DEFAULT_SLA_POLICY.get(incident.priority, DEFAULT_SLA_POLICY["medium"])

    resp_target = int(incident.sla_response_target_minutes or default_rule["response_target_minutes"])
    res_target = int(incident.sla_resolution_target_minutes or default_rule["resolution_target_minutes"])
    threshold_pct = int(incident.sla_at_risk_threshold_pct or default_rule["at_risk_threshold_pct"])

    is_resolved = incident.status in ("resolved", "closed") or bool(incident.resolved_at or incident.closed_at)
    res_end = (incident.resolved_at or incident.closed_at) if is_resolved else now
    ack_end = incident.acknowledged_at if incident.acknowledged_at else (res_end if is_resolved else now)
    response_is_implicit = bool(
        is_resolved
        and (
            incident.acknowledged_at is None
            or (
                incident.resolved_at is not None
                and incident.acknowledged_at == incident.resolved_at
            )
        )
    )

    # Maintenance pause seconds (frozen on terminal incidents, computed live on open ones)
    if is_resolved and incident.sla_paused_total_seconds:
        paused_res_sec = int(incident.sla_paused_total_seconds)
        paused_resp_sec = min(paused_res_sec, max(0, int((ack_end - opened_at).total_seconds())))
        is_paused = False
    else:
        paused_res_sec, is_paused = compute_maintenance_pause(
            incident, opened_at, res_end, now=now, maintenance_windows=maintenance_windows
        )
        if incident.acknowledged_at:
            paused_resp_sec, _ = compute_maintenance_pause(
                incident, opened_at, incident.acknowledged_at, now=now, maintenance_windows=maintenance_windows
            )
        else:
            paused_resp_sec = paused_res_sec

    resp_elapsed_sec = max(0.0, (ack_end - opened_at).total_seconds() - paused_resp_sec)
    res_elapsed_sec = max(0.0, (res_end - opened_at).total_seconds() - paused_res_sec)

    effective_resp_due = (
        (incident.sla_response_due_at or (opened_at + timedelta(minutes=resp_target)))
        + timedelta(seconds=max(0, paused_resp_sec - int(incident.sla_paused_total_seconds or 0)))
    )
    effective_res_due = (
        (incident.sla_resolution_due_at or (opened_at + timedelta(minutes=res_target)))
        + timedelta(seconds=max(0, paused_res_sec - int(incident.sla_paused_total_seconds or 0)))
    )

    resp_eval = _evaluate_single_metric(
        target_minutes=resp_target,
        threshold_pct=threshold_pct,
        elapsed_seconds=resp_elapsed_sec,
        finalized=bool(incident.acknowledged_at) or is_resolved,
        due_at=effective_resp_due,
        breached_at=incident.sla_response_breached_at,
        is_paused=is_paused,
    )
    resp_eval["is_implicit"] = response_is_implicit
    res_eval = _evaluate_single_metric(
        target_minutes=res_target,
        threshold_pct=threshold_pct,
        elapsed_seconds=res_elapsed_sec,
        finalized=is_resolved,
        due_at=effective_res_due,
        breached_at=incident.sla_resolution_breached_at,
        is_paused=is_paused,
    )

    if is_resolved:
        if res_eval["status"] == "breached":
            overall = "breached"
            resolved_within_sla = False
            over_res = res_eval["overdue_minutes"]
            if resp_eval["status"] == "breached":
                over_resp = resp_eval["overdue_minutes"]
                resp_tag = "Respuesta implícita" if response_is_implicit else "Respuesta"
                verdict_label = (
                    f"Resolución fuera de SLA (+{format_duration_es(over_res)}) · "
                    f"{resp_tag} (+{format_duration_es(over_resp)})"
                )
            else:
                verdict_label = f"Resolución fuera de SLA (+{format_duration_es(over_res)})"
        elif resp_eval["status"] == "breached":
            overall = "partial"
            resolved_within_sla = False
            over_resp = resp_eval["overdue_minutes"]
            resp_tag = "Respuesta implícita" if response_is_implicit else "Respuesta"
            verdict_label = f"SLA parcial · {resp_tag} fuera de SLA (+{format_duration_es(over_resp)})"
        else:
            overall = "met"
            resolved_within_sla = True
            verdict_label = (
                "Resuelto dentro del SLA (respuesta implícita al resolver)"
                if response_is_implicit
                else "Resuelto dentro del SLA"
            )
    else:
        resolved_within_sla = None
        if is_paused:
            overall = "paused"
            verdict_label = "SLA pausado por mantenimiento"
        elif res_eval["status"] == "breached":
            overall = "breached"
            over = res_eval["overdue_minutes"]
            verdict_label = (
                f"Resolución vencida hace {format_duration_es(over)}"
                if over > 0
                else "Resolución vencida"
            )
        elif resp_eval["status"] == "breached":
            overall = "breached"
            over = resp_eval["overdue_minutes"]
            verdict_label = (
                f"Respuesta vencida hace {format_duration_es(over)}"
                if over > 0
                else "Respuesta vencida"
            )
        elif res_eval["status"] == "at_risk":
            overall = "at_risk"
            verdict_label = f"En riesgo · Resolución ({format_duration_es(max(0, res_eval['remaining_minutes']))} restantes)"
        elif resp_eval["status"] == "at_risk":
            overall = "at_risk"
            verdict_label = f"En riesgo · Respuesta ({format_duration_es(max(0, resp_eval['remaining_minutes']))} restantes)"
        else:
            overall = "on_track"
            if not incident.acknowledged_at:
                verdict_label = (
                    f"Respuesta · quedan {format_duration_es(max(0, resp_eval['remaining_minutes']))} "
                    f"de {format_duration_es(resp_target)}"
                )
            else:
                verdict_label = (
                    f"Resolución · quedan {format_duration_es(max(0, res_eval['remaining_minutes']))} "
                    f"de {format_duration_es(res_target)}"
                )

    return {
        "overall_status": overall,
        "is_resolved": is_resolved,
        "resolved_within_sla": resolved_within_sla,
        "resolution_met": (res_eval["status"] == "met") if is_resolved else None,
        "response_met": (resp_eval["status"] == "met") if (incident.acknowledged_at or is_resolved) else None,
        "verdict_label": verdict_label,
        "is_paused": is_paused,
        "paused_seconds": paused_res_sec,
        "is_estimated": bool(incident.sla_backfilled),
        "using_default_policy": incident.sla_response_target_minutes is None,
        "response": resp_eval,
        "resolution": res_eval,
    }
