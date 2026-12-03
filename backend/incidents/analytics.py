"""Incident Analytics aggregation for BI, external automation and SLA/team reporting (Pull)."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from django.utils import timezone

from .models import Incident, IncidentTimelineEvent
from .sla import PRIORITY_ORDER, evaluate_incident_sla, preload_maintenance_windows

MAX_ANALYTICS_RANGE_DAYS = 90
CONNECTIVITY_MODULES = (
    "monitoring",
    "api_check",
    "ssl",
    "dns",
    "domain",
    "security_headers",
    "agent_probe",
    "other",
)


def _avg(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 1) if values else None


def _rate(num: int, den: int) -> float | None:
    return round((num / den) * 100.0, 1) if den > 0 else None


def build_incident_analytics(
    organization,
    *,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute bounded incident, SLA, module, team and responder analytics for an organization."""
    now = now or timezone.now()
    limits = organization.get_plan_limits() if organization else {}
    retention_days = min(
        MAX_ANALYTICS_RANGE_DAYS,
        max(7, int(limits.get("metrics_retention_days", 30) or 30)),
    )

    end_dt = min(date_to, now) if date_to else now
    earliest_allowed = now - timedelta(days=retention_days)
    default_start = max(earliest_allowed, end_dt - timedelta(days=min(30, retention_days)))

    range_clamped = False
    if date_from is None:
        start_dt = default_start
    else:
        start_dt = date_from
        if start_dt < earliest_allowed:
            start_dt = earliest_allowed
            range_clamped = True
        if (end_dt - start_dt) > timedelta(days=MAX_ANALYTICS_RANGE_DAYS):
            start_dt = end_dt - timedelta(days=MAX_ANALYTICS_RANGE_DAYS)
            range_clamped = True

    if start_dt > end_dt:
        start_dt = end_dt

    incidents = list(
        Incident.objects.filter(
            organization_id=organization.id,
            opened_at__gte=start_dt,
            opened_at__lte=end_dt,
        )
        .select_related("assigned_team", "assigned_to", "acknowledged_by", "resolved_by")
        .prefetch_related("responders__user", "timeline_events__actor")
        .order_by("-opened_at")
    )

    min_opened = min((i.opened_at for i in incidents if i.opened_at), default=None)
    windows = (
        preload_maintenance_windows(organization.id, min_start=min_opened)
        if incidents
        else []
    )

    summary_mtta: list[float] = []
    summary_mttr: list[float] = []
    total_resolved = 0
    total_within = 0
    total_partial = 0
    total_outside = 0
    total_estimated_resolved = 0
    total_active_breached = 0
    total_active_at_risk = 0

    prio_buckets = {
        p: {"total": 0, "resolved": 0, "within_sla": 0, "partial_sla": 0, "outside_sla": 0, "mtta": [], "mttr": []}
        for p in PRIORITY_ORDER
    }
    mod_buckets = {
        m: {"total": 0, "resolved": 0, "within_sla": 0, "outside_sla": 0, "mtta": [], "mttr": []}
        for m in CONNECTIVITY_MODULES
    }
    team_buckets: dict[str, dict[str, Any]] = {}
    responder_buckets: dict[str, dict[str, Any]] = {}

    for inc in incidents:
        sla = evaluate_incident_sla(inc, now=now, maintenance_windows=windows)
        is_terminal = inc.status in (Incident.Status.RESOLVED, Incident.Status.CLOSED)
        mtta = sla["response"]["actual_minutes"] if inc.acknowledged_at else None
        mttr = sla["resolution"]["actual_minutes"] if is_terminal else None

        pb = prio_buckets.setdefault(
            inc.priority,
            {"total": 0, "resolved": 0, "within_sla": 0, "partial_sla": 0, "outside_sla": 0, "mtta": [], "mttr": []},
        )
        pb["total"] += 1

        mod_key = inc.target_type if inc.target_type in mod_buckets else "other"
        mb = mod_buckets[mod_key]
        mb["total"] += 1

        if mtta is not None:
            summary_mtta.append(mtta)
            pb["mtta"].append(mtta)
            mb["mtta"].append(mtta)

        if is_terminal:
            total_resolved += 1
            pb["resolved"] += 1
            mb["resolved"] += 1
            if mttr is not None:
                summary_mttr.append(mttr)
                pb["mttr"].append(mttr)
                mb["mttr"].append(mttr)
            if sla["is_estimated"]:
                total_estimated_resolved += 1
            if sla["overall_status"] == "met":
                total_within += 1
                pb["within_sla"] += 1
                mb["within_sla"] += 1
            elif sla["overall_status"] == "partial":
                total_partial += 1
                pb["partial_sla"] += 1
                mb["outside_sla"] += 1
            else:
                total_outside += 1
                pb["outside_sla"] += 1
                mb["outside_sla"] += 1
        else:
            if sla["overall_status"] == "breached":
                total_active_breached += 1
            elif sla["overall_status"] == "at_risk":
                total_active_at_risk += 1

        # Team aggregation
        if inc.assigned_team_id:
            tkey = str(inc.assigned_team_id)
            tb = team_buckets.setdefault(
                tkey,
                {
                    "team_id": tkey,
                    "team_name": inc.assigned_team_name or (inc.assigned_team.name if inc.assigned_team else ""),
                    "incidents_total": 0,
                    "incidents_resolved": 0,
                    "resolved_within_sla": 0,
                    "mtta": [],
                    "mttr": [],
                },
            )
            tb["incidents_total"] += 1
            if mtta is not None:
                tb["mtta"].append(mtta)
            if is_terminal:
                tb["incidents_resolved"] += 1
                if mttr is not None:
                    tb["mttr"].append(mttr)
                if sla["overall_status"] == "met":
                    tb["resolved_within_sla"] += 1

        # Responder aggregation
        seen_users_in_inc: set[str] = set()
        for resp in inc.responders.all():
            rkey = str(resp.user_id) if resp.user_id else f"deleted:{resp.user_name}"
            seen_users_in_inc.add(rkey)
            rb = responder_buckets.setdefault(
                rkey,
                {
                    "user_id": str(resp.user_id) if resp.user_id else None,
                    "name": (
                        (resp.user.get_full_name() or resp.user.email)
                        if resp.user
                        else (resp.user_name or "Usuario eliminado")
                    ),
                    "incidents_assigned": 0,
                    "incidents_as_commander": 0,
                    "incidents_resolved": 0,
                    "resolved_within_sla": 0,
                    "individual_response_minutes": [],
                    "notes_count": 0,
                    "total_actions": 0,
                },
            )
            rb["incidents_assigned"] += 1
            if resp.role == "commander":
                rb["incidents_as_commander"] += 1
            if is_terminal:
                rb["incidents_resolved"] += 1
                if sla["overall_status"] == "met":
                    rb["resolved_within_sla"] += 1
            if resp.acknowledged_at and resp.assigned_at:
                rb["individual_response_minutes"].append(
                    round(max(0.0, (resp.acknowledged_at - resp.assigned_at).total_seconds() / 60.0), 1)
                )

        # Action counts per human actor on timeline
        for ev in inc.timeline_events.all():
            if not ev.actor_id:
                continue
            rkey = str(ev.actor_id)
            if rkey not in responder_buckets:
                actor_name = (
                    (ev.actor.get_full_name() or ev.actor.email)
                    if ev.actor
                    else (ev.actor_name or "Usuario eliminado")
                )
                responder_buckets[rkey] = {
                    "user_id": rkey,
                    "name": actor_name,
                    "incidents_assigned": 0,
                    "incidents_as_commander": 0,
                    "incidents_resolved": 0,
                    "resolved_within_sla": 0,
                    "individual_response_minutes": [],
                    "notes_count": 0,
                    "total_actions": 0,
                }
            responder_buckets[rkey]["total_actions"] += 1
            if ev.event_type == IncidentTimelineEvent.EventType.NOTE_ADDED:
                responder_buckets[rkey]["notes_count"] += 1

    by_priority = [
        {
            "priority": p,
            "total": prio_buckets[p]["total"],
            "resolved": prio_buckets[p]["resolved"],
            "within_sla": prio_buckets[p]["within_sla"],
            "partial_sla": prio_buckets[p]["partial_sla"],
            "outside_sla": prio_buckets[p]["outside_sla"],
            "sla_compliance_rate": _rate(prio_buckets[p]["within_sla"], prio_buckets[p]["resolved"]),
            "avg_mtta_minutes": _avg(prio_buckets[p]["mtta"]),
            "avg_mttr_minutes": _avg(prio_buckets[p]["mttr"]),
        }
        for p in PRIORITY_ORDER
    ]

    by_module = [
        {
            "module": m,
            "total": mod_buckets[m]["total"],
            "resolved": mod_buckets[m]["resolved"],
            "within_sla": mod_buckets[m]["within_sla"],
            "outside_sla": mod_buckets[m]["outside_sla"],
            "sla_compliance_rate": _rate(mod_buckets[m]["within_sla"], mod_buckets[m]["resolved"]),
            "avg_mtta_minutes": _avg(mod_buckets[m]["mtta"]),
            "avg_mttr_minutes": _avg(mod_buckets[m]["mttr"]),
        }
        for m in CONNECTIVITY_MODULES
        if mod_buckets[m]["total"] > 0
    ]

    by_team = [
        {
            "team_id": tb["team_id"],
            "team_name": tb["team_name"],
            "incidents_total": tb["incidents_total"],
            "incidents_resolved": tb["incidents_resolved"],
            "resolved_within_sla": tb["resolved_within_sla"],
            "sla_compliance_rate": _rate(tb["resolved_within_sla"], tb["incidents_resolved"]),
            "avg_mtta_minutes": _avg(tb["mtta"]),
            "avg_mttr_minutes": _avg(tb["mttr"]),
        }
        for tb in sorted(team_buckets.values(), key=lambda x: (-x["incidents_total"], x["team_name"]))
    ]

    by_responder = [
        {
            "user_id": rb["user_id"],
            "name": rb["name"],
            "incidents_assigned": rb["incidents_assigned"],
            "incidents_as_commander": rb["incidents_as_commander"],
            "incidents_resolved": rb["incidents_resolved"],
            "resolved_within_sla": rb["resolved_within_sla"],
            "sla_compliance_rate": _rate(rb["resolved_within_sla"], rb["incidents_resolved"]),
            "avg_individual_response_minutes": _avg(rb["individual_response_minutes"]),
            "notes_count": rb["notes_count"],
            "total_actions": rb["total_actions"],
        }
        for rb in sorted(
            responder_buckets.values(),
            key=lambda x: (-x["incidents_assigned"], -x["total_actions"], x["name"].lower()),
        )
    ]

    return {
        "window": {
            "from": start_dt.isoformat(),
            "to": end_dt.isoformat(),
            "retention_days": retention_days,
            "max_range_days": MAX_ANALYTICS_RANGE_DAYS,
            "range_clamped": range_clamped,
        },
        "summary": {
            "total": len(incidents),
            "resolved": total_resolved,
            "within_sla": total_within,
            "partial_sla": total_partial,
            "outside_sla": total_outside,
            "estimated_resolved": total_estimated_resolved,
            "active_breached": total_active_breached,
            "active_at_risk": total_active_at_risk,
            "sla_compliance_rate": _rate(total_within, total_resolved),
            "avg_mtta_minutes": _avg(summary_mtta),
            "avg_mttr_minutes": _avg(summary_mttr),
        },
        "by_priority": by_priority,
        "by_module": by_module,
        "by_team": by_team,
        "by_responder": by_responder,
        "generated_at": now.isoformat(),
    }
