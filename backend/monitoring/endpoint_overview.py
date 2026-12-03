"""Single-endpoint 360 overview & cursor-paginated check history service.

Reuses the organization unified classifier, SLA maintenance intervals,
coverage matching, and Spanish event humanization so Dashboard and
Endpoint 360 never diverge on state, availability, latency, or wording.
"""

from __future__ import annotations

import base64
import datetime as dt_mod
import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone as dt_timezone
from typing import Any

from django.core.cache import cache
from django.db.models import Avg, Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from alerts.models import Alert
from api_checks.services import mask_request_headers
from audit.models import AuditLog
from common.authorization import RELATED_MODULES, effective_permissions, uses_custom_permissions
from common.dashboard.classifier import SEVERITY_RANK, classify_organization_resources
from common.dashboard.events import (
    _describe_transition,
    _format_duration_es,
    _humanize_alert,
    _humanize_incident,
)
from common.dashboard.timeseries import (
    RANGE_CONFIG,
    _is_in_intervals,
    _load_sla_maintenance_intervals,
    _percentile,
)
from common.models import ResourceStateTransition
from common.query_params import parse_bounded_int
from common.scan_serializers import availability
from dns_monitor.models import DNSChangeHistory, DNSRecord
from dns_monitor.services import DNSMonitorService
from domain.models import DomainChangeHistory, DomainInfo
from incidents.models import Incident, IncidentAlert
from notifications.models import NotificationChannel
from organizations.plans import check_interval_options, heartbeat_interval_options
from security_headers.models import SecurityHeaderTarget
from ssl_monitor.models import SSLCertificate

from .coverage import applicable, candidates, format_coverage_audit_description, matches, registry
from .models import MonitoringCheck, MonitoringTarget, TargetCoverage
from .presentation import check_presentation
from .serializers import build_heartbeat_url

logger = logging.getLogger(__name__)

_CACHE_TTL_SECONDS = 30
_MODULE_LABELS = {
    "uptime": "Disponibilidad",
    "ssl": "SSL / TLS",
    "dns": "DNS",
    "domain": "Dominio",
    "security": "Cabeceras de seguridad",
    "incidents": "Incidentes",
    "alerts": "Alertas",
    "downtime": "Interrupción",
}


def _ver_key(organization_id, target_id) -> str:
    return f"endpoint_ov_ver:{organization_id}:{target_id}"


def invalidate_endpoint_overview_cache(organization_id, target_id) -> None:
    """Bump the per-target cache version so any cached overview refreshes on next read."""
    if not organization_id or not target_id:
        return
    vk = _ver_key(organization_id, target_id)
    ver = int(cache.get(vk) or 0) + 1
    cache.set(vk, ver, timeout=3600)


def _epoch_ms(dt) -> int | None:
    return int(dt.timestamp() * 1000) if dt is not None else None


def _format_utc_gap(from_ms: int, to_ms: int, now: datetime) -> str:
    f_dt = datetime.fromtimestamp(from_ms / 1000.0, tz=dt_timezone.utc)
    t_dt = datetime.fromtimestamp(to_ms / 1000.0, tz=dt_timezone.utc)
    now_utc = now.astimezone(dt_timezone.utc)
    ends_now = (now_utc.timestamp() - t_dt.timestamp()) <= 180
    f_label = (
        f_dt.strftime("%H:%M")
        if f_dt.date() == now_utc.date()
        else f_dt.strftime("%d/%m %H:%M")
    )
    if ends_now:
        return f"{f_label}–hoy UTC"
    t_label = (
        t_dt.strftime("%H:%M")
        if t_dt.date() == f_dt.date()
        else t_dt.strftime("%d/%m %H:%M")
    )
    return f"{f_label}–{t_label} UTC"


def _format_issuer(raw: str | None) -> str:
    if not raw:
        return "—"
    import re

    org_m = re.search(r"(?:^|[,/])\s*(?:O|organizationName)=([^,/]+)", raw, flags=re.IGNORECASE)
    cn_m = re.search(r"(?:^|[,/])\s*(?:CN|commonName)=([^,/]+)", raw, flags=re.IGNORECASE)
    parts = [m.group(1).strip() for m in (org_m, cn_m) if m and m.group(1).strip()]
    return " · ".join(parts) if parts else raw


def _dns_values_list(raw_val: str | None) -> list[str]:
    if not raw_val:
        return []
    return [line.strip() for line in str(raw_val).splitlines() if line.strip()]


def _build_series_and_availability(
    target: MonitoringTarget,
    range_key: str,
    now: datetime,
) -> dict[str, Any]:
    total_seconds, bucket_seconds = RANGE_CONFIG.get(range_key, RANGE_CONFIG["24h"])
    since = now - timedelta(seconds=total_seconds)
    prev_since = since - timedelta(seconds=total_seconds)

    start_epoch = int(since.timestamp() // bucket_seconds * bucket_seconds)
    end_epoch = int(now.timestamp())
    bucket_epochs = list(range(start_epoch, end_epoch + 1, bucket_seconds)) or [start_epoch]

    buckets = {
        ep: {
            "ok_sec": 0.0,
            "degraded_sec": 0.0,
            "fail_sec": 0.0,
            "maint_sec": 0.0,
            "ok": 0,
            "degraded": 0,
            "fail": 0,
            "maint": 0,
            "ok_lats": [],
            "peak_ms": None,
            "peak_ts": None,
        }
        for ep in bucket_epochs
    }

    def _bucket_for(ts: float) -> int:
        ep = int(ts // bucket_seconds * bucket_seconds)
        if ep in buckets:
            return ep
        return bucket_epochs[0] if ep < bucket_epochs[0] else bucket_epochs[-1]

    global_iv, scoped_iv = _load_sla_maintenance_intervals(target.organization_id, since, now)
    rid = str(target.pk)
    cadence = float(max(10, int(target.interval or 60)))
    max_cover = max(cadence * 1.5, 90.0)
    now_ts = now.timestamp()

    checks = list(
        MonitoringCheck.objects.filter(
            target_id=target.pk,
            checked_at__gte=since,
            checked_at__lte=now,
        )
        .values("id", "checked_at", "status", "latency", "details")
        .order_by("checked_at")
    )

    total_ok_sec = 0.0
    total_degraded_sec = 0.0
    total_fail_sec = 0.0
    total_maint_sec = 0.0
    all_ok_lats: list[float] = []

    for idx, chk in enumerate(checks):
        ts = chk["checked_at"].timestamp()
        st = (chk["status"] or "").lower()
        lat = chk["latency"]
        if idx + 1 < len(checks):
            gap = checks[idx + 1]["checked_at"].timestamp() - ts
            cover = min(max(gap, 1.0), max_cover)
        else:
            cover = min(max(now_ts - ts, 1.0), cadence)

        b = buckets[_bucket_for(ts)]
        if _is_in_intervals(ts, global_iv, scoped_iv, "monitoring", rid):
            b["maint_sec"] += cover
            b["maint"] += 1
            total_maint_sec += cover
            continue

        if st == "up":
            b["ok_sec"] += cover
            b["ok"] += 1
            total_ok_sec += cover
        elif st == "slow":
            b["degraded_sec"] += cover
            b["degraded"] += 1
            total_degraded_sec += cover
        else:
            b["fail_sec"] += cover
            b["fail"] += 1
            total_fail_sec += cover

        if st in ("up", "slow") and lat is not None and lat >= 0:
            f_lat = float(lat)
            b["ok_lats"].append(f_lat)
            all_ok_lats.append(f_lat)
            if b["peak_ms"] is None or f_lat > b["peak_ms"]:
                b["peak_ms"] = round(f_lat, 1)
                b["peak_ts"] = int(ts * 1000)

    prev_ok_lats = [
        float(v)
        for v in MonitoringCheck.objects.filter(
            target_id=target.pk,
            checked_at__gte=prev_since,
            checked_at__lt=since,
            status__in=["up", "slow"],
            latency__isnull=False,
        ).values_list("latency", flat=True)
        if v >= 0
    ]

    series: list[dict[str, Any]] = []
    for ep in bucket_epochs:
        b = buckets[ep]
        n = b["ok"] + b["degraded"] + b["fail"] + b["maint"]
        series.append(
            {
                "ts": ep * 1000,
                "ok": b["ok"],
                "degraded": b["degraded"],
                "fail": b["fail"],
                "maintenance": b["maint"],
                "ok_sec": round(b["ok_sec"], 1),
                "degraded_sec": round(b["degraded_sec"], 1),
                "fail_sec": round(b["fail_sec"], 1),
                "maint_sec": round(b["maint_sec"], 1),
                "n": n,
                "p50": _percentile(b["ok_lats"], 50),
                "p95": _percentile(b["ok_lats"], 95),
                "peak_ms": b["peak_ms"],
                "peak_resource": target.name if b["peak_ms"] is not None else None,
                "peak_ts": b["peak_ts"],
                "gap_type": None,
                "gap_from_ts": None,
                "gap_to_ts": None,
            }
        )

    created_ts = target.created_at.timestamp() if target.created_at else since.timestamp()
    stopped_gap_threshold_sec = max(3.0 * cadence, float(bucket_seconds) * 2.0, 180.0)
    gaps: list[dict[str, Any]] = []

    idx = 0
    total_buckets = len(series)
    while idx < total_buckets:
        if series[idx]["n"] > 0:
            idx += 1
            continue
        run_start = idx
        while idx < total_buckets and series[idx]["n"] == 0:
            idx += 1
        run_end = idx - 1

        active_indices = [
            k for k in range(run_start, run_end + 1) if (bucket_epochs[k] + bucket_seconds) > created_ts
        ]
        for k in range(run_start, run_end + 1):
            series[k]["gap_type"] = "no_data"

        gap_from_sec = bucket_epochs[active_indices[0]] if active_indices else bucket_epochs[run_start]
        gap_to_sec = min(end_epoch, bucket_epochs[run_end] + bucket_seconds)
        gap_duration = max(0, gap_to_sec - gap_from_sec)
        g_type = "stopped" if active_indices and gap_duration >= stopped_gap_threshold_sec else "no_data"
        from_ms = gap_from_sec * 1000
        to_ms = gap_to_sec * 1000

        target_indices = active_indices if g_type == "stopped" else list(range(run_start, run_end + 1))
        for k in target_indices:
            series[k]["gap_type"] = g_type
            series[k]["gap_from_ts"] = from_ms
            series[k]["gap_to_ts"] = to_ms
        gaps.append(
            {
                "from": from_ms,
                "to": to_ms,
                "type": g_type,
                "label": f"{'Monitoreo detenido' if g_type == 'stopped' else 'Sin datos'} · {_format_utc_gap(from_ms, to_ms, now)}",
            }
        )

    eligible_sec = total_ok_sec + total_degraded_sec + total_fail_sec
    observed_sec = eligible_sec + total_maint_sec
    raw_avail = round(((total_ok_sec + total_degraded_sec) / eligible_sec) * 100.0, 2) if eligible_sec > 0 else None
    coverage_pct = min(100.0, round((observed_sec / total_seconds) * 100.0, 1)) if total_seconds > 0 else 0.0
    downtime_min = round(total_fail_sec / 60.0, 1) if eligible_sec > 0 else 0.0
    expected_checks = max(1, round(total_seconds / cadence))
    expected_str = f"{expected_checks:,}".replace(",", " ")
    coverage_summary = f"Cobertura {round(coverage_pct)} % · {len(checks)} de ~{expected_str} checks esperados"

    # Longest empty gap formatted for insufficient-coverage explanation
    longest_gap = max(gaps, key=lambda g: g["to"] - g["from"]) if gaps else {
        "from": int(since.timestamp() * 1000),
        "to": int(now.timestamp() * 1000),
    }
    gap_label = _format_utc_gap(longest_gap["from"], longest_gap["to"], now)

    latest_gap_to_ms = max((g["to"] for g in gaps), default=None)
    continuous_data_since = None
    if checks:
        after_gap = (
            [c for c in checks if _epoch_ms(c["checked_at"]) >= latest_gap_to_ms]
            if latest_gap_to_ms is not None
            else checks
        )
        first_cont = after_gap[0] if after_gap else checks[-1]
        continuous_data_since = _epoch_ms(first_cont["checked_at"])

    if raw_avail is None or coverage_pct < 50.0:
        avail_pct = None
        avail_status = "insufficient"
        avail_reason = (
            f"Cobertura {round(coverage_pct)} % · sin datos {gap_label}"
            if checks
            else f"Sin datos en el rango ({gap_label})"
        )
    elif coverage_pct < 95.0:
        avail_pct = raw_avail
        avail_status = "partial"
        avail_reason = f"Cobertura {round(coverage_pct)} % · parcial"
    else:
        avail_pct = raw_avail
        avail_status = "complete"
        avail_reason = f"{downtime_min} min caídos" if downtime_min > 0 else f"{len(checks)} checks"

    p50_ms = _percentile(all_ok_lats, 50)
    p95_ms = _percentile(all_ok_lats, 95)
    p95_prev_ms = _percentile(prev_ok_lats, 95)
    p95_delta_pct = (
        round(((p95_ms - p95_prev_ms) / p95_prev_ms) * 100.0, 1)
        if p95_ms is not None and p95_prev_ms is not None and p95_prev_ms > 0
        else None
    )

    # Extract actual downtime outage intervals from raw checks for fused Actividad timeline
    outages: list[dict[str, Any]] = []
    down_rows = [c for c in checks if (c["status"] or "").lower() in ("down", "error")]
    if down_rows:
        clusters = [[down_rows[0]]]
        gap_limit = max(int(target.interval or 60) * 3, 180)
        for row in down_rows[1:]:
            if (row["checked_at"] - clusters[-1][-1]["checked_at"]).total_seconds() <= gap_limit:
                clusters[-1].append(row)
            else:
                clusters.append([row])
        for cluster in clusters:
            started_at = cluster[0]["checked_at"]
            last_down = cluster[-1]["checked_at"]
            next_up = (
                MonitoringCheck.objects.filter(
                    target_id=target.pk,
                    checked_at__gt=last_down,
                    status__in=("up", "slow"),
                )
                .order_by("checked_at")
                .values_list("checked_at", flat=True)
                .first()
            )
            end_dt = next_up or now
            dur_s = max(int((end_dt - started_at).total_seconds()), int(target.interval or 60))
            det = cluster[0]["details"] or {}
            msg = det.get("error") or f"HTTP {det['status_code']}" if det.get("status_code") else "Interrupción de conexión"
            outages.append(
                {
                    "id": f"outage:{cluster[0]['id']}",
                    "at": _epoch_ms(started_at),
                    "resolved_at": _epoch_ms(next_up) if next_up else None,
                    "ongoing": next_up is None,
                    "duration_formatted": _format_duration_es(dur_s),
                    "checks_failed": len(cluster),
                    "status_code": det.get("status_code"),
                    "message": str(msg),
                }
            )

    return {
        "since": since,
        "bucket_seconds": bucket_seconds,
        "latest_gap_to_ms": latest_gap_to_ms,
        "continuous_data_since": continuous_data_since,
        "availability": {
            "pct": avail_pct,
            "raw_pct": raw_avail,
            "coverage_pct": coverage_pct,
            "expected_checks": expected_checks,
            "coverage_summary": coverage_summary,
            "status": avail_status,
            "reason": avail_reason,
            "total_checks": len(checks),
            "downtime_min": downtime_min,
        },
        "latency": {
            "p50_ms": p50_ms,
            "p95_ms": p95_ms,
            "p95_prev_ms": p95_prev_ms,
            "p95_delta_pct": p95_delta_pct,
            "n": len(all_ok_lats),
            "sample_warning": 0 < len(all_ok_lats) < 30,
            "limit_ms": target.max_latency_ms,
        },
        "series": series,
        "gaps": gaps,
        "outages": outages,
    }


def _build_daily_30d(target: MonitoringTarget, now: datetime) -> dict[str, Any]:
    now_utc = now.astimezone(dt_timezone.utc)
    since_30d = now_utc - timedelta(days=30)
    cadence = float(max(10, int(target.interval or 60)))
    rows = (
        MonitoringCheck.objects.filter(target_id=target.pk, checked_at__gte=since_30d, checked_at__lte=now_utc)
        .annotate(day=TruncDate("checked_at", tzinfo=dt_timezone.utc))
        .values("day")
        .annotate(
            total=Count("id"),
            up=Count("id", filter=Q(status__in=("up", "slow"))),
            down=Count("id", filter=Q(status__in=("down", "error"))),
            slow=Count("id", filter=Q(status="slow")),
            avg_lat=Avg("latency", filter=Q(status__in=("up", "slow"), latency__isnull=False)),
        )
        .order_by("day")
    )
    day_map = {r["day"]: r for r in rows}

    days = []
    days_with_data = 0
    total_checks_all = 0
    up_checks_all = 0

    for offset in range(29, -1, -1):
        d_date = (now_utc - timedelta(days=offset)).date()
        entry = day_map.get(d_date)
        if entry and entry["total"] > 0:
            days_with_data += 1
            t = int(entry["total"])
            u = int(entry["up"])
            dw = int(entry["down"])
            sl = int(entry["slow"])
            total_checks_all += t
            up_checks_all += u
            st = "down" if dw > 0 else ("degraded" if sl > 0 else "healthy")
            if d_date == now_utc.date():
                day_start = datetime(d_date.year, d_date.month, d_date.day, tzinfo=dt_timezone.utc)
                elapsed_sec = min(86400.0, max(cadence, (now_utc - day_start).total_seconds()))
            else:
                elapsed_sec = 86400.0
            day_cov = min(100.0, round(((t * cadence) / elapsed_sec) * 100.0, 1))
            day_down_min = round((dw * cadence) / 60.0, 1) if dw > 0 else 0.0
            days.append(
                {
                    "date": d_date.isoformat(),
                    "label": d_date.strftime("%d %b"),
                    "status": st,
                    "uptime_pct": round((u / t) * 100.0, 2),
                    "coverage_pct": day_cov,
                    "total_checks": t,
                    "down_checks": dw,
                    "slow_checks": sl,
                    "downtime_min": day_down_min,
                    "avg_latency": round(float(entry["avg_lat"])) if entry["avg_lat"] is not None else None,
                }
            )
        else:
            days.append(
                {
                    "date": d_date.isoformat(),
                    "label": d_date.strftime("%d %b"),
                    "status": "no_data",
                    "uptime_pct": None,
                    "coverage_pct": 0.0,
                    "total_checks": 0,
                    "down_checks": 0,
                    "slow_checks": 0,
                    "downtime_min": 0.0,
                    "avg_latency": None,
                }
            )

    return {
        "days_with_data": days_with_data,
        "total_days": 30,
        "uptime_pct": round((up_checks_all / total_checks_all) * 100.0, 2) if total_checks_all > 0 else None,
        "days": days,
    }


def _evaluate_coverage_rows(
    target: MonitoringTarget,
    user,
    classified: dict[str, Any],
    latency_p95: float | None,
    target_state: dict[str, Any],
    availability_data: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Build the 5 structured coverage rows plus expiry/headers KPI snapshots."""
    org_id = target.organization_id
    capabilities = set(effective_permissions(user)) if user else set()
    res_map = classified["resource_by_target_key"]

    links = (
        TargetCoverage.objects.filter(target=target)
        .select_related("ssl", "domain", "security")
        .prefetch_related("dns")
        .first()
    )

    cov_insufficient = (
        target_state["value"] == "healthy"
        and availability_data.get("status") == "insufficient"
    )
    if cov_insufficient:
        cov_pct_int = round(float(availability_data.get("coverage_pct") or 0))
        uptime_row_state = "no_data"
        uptime_state_label = "Sin datos suficientes"
        uptime_key = f"Cobertura {cov_pct_int} %" + (f" · p95 {round(latency_p95)} ms" if latency_p95 is not None else "")
    else:
        uptime_row_state = target_state["value"]
        uptime_state_label = None
        uptime_key = f"p95 {round(latency_p95)} ms" if latency_p95 is not None else (target_state["reason"] or "Sin datos")

    uptime_row = {
        "module": "uptime",
        "label": "Disponibilidad",
        "linked": True,
        "applicable": True,
        "restricted": False,
        "needs_review": False,
        "state": uptime_row_state,
        "state_label": uptime_state_label,
        "key_value": uptime_key,
        "module_href": f"/monitoring?target={target.pk}",
        "linked_ids": [str(target.pk)],
        "candidates": [],
        "detail": {
            "endpoint": target.endpoint,
            "method": target.http_method or "GET",
            "interval_s": target.interval,
            "max_latency_ms": target.max_latency_ms,
            "origin": "agent" if target.runner_type == "agent" else "cloud",
        },
    }

    rows: list[dict[str, Any]] = [uptime_row]
    expiry_candidates: list[dict[str, Any]] = []
    headers_kpi: dict[str, Any] = {"grade": None, "score": None, "state": "no_data", "has_csp": None}
    linked_targets_for_activity: list[tuple[str, str]] = [("monitoring", str(target.pk))]
    linked_mod_ids: dict[str, list[str]] = {"uptime": [str(target.pk)]}

    module_defs = [
        ("ssl", "Certificado SSL", "/ssl", "ssl"),
        ("dns", "Registros DNS", "/dns", "dns"),
        ("domain", "Dominio", "/domains", "domain"),
        ("security", "Cabeceras de seguridad", "/security-headers", "security_headers"),
    ]

    for mod, title, route_path, alert_type in module_defs:
        can_read = RELATED_MODULES[mod] + ".read" in capabilities
        if not can_read:
            rows.append(
                {
                    "module": mod,
                    "label": title,
                    "linked": False,
                    "applicable": True,
                    "restricted": True,
                    "needs_review": False,
                    "state": "no_data",
                    "state_label": None,
                    "key_value": "Sin acceso",
                    "module_href": route_path,
                    "linked_ids": [],
                    "candidates": [],
                    "detail": None,
                }
            )
            continue

        allowed = applicable(target, mod)
        stored = (
            list(links.dns.all())
            if links and mod == "dns"
            else ([getattr(links, mod)] if links and getattr(links, mod, None) else [])
        )
        valid = [r for r in stored if matches(target, mod, r)]
        needs_review = bool(stored and len(valid) != len(stored))
        if needs_review:
            valid = []

        choices = candidates(target, mod) if allowed else []
        choice_items = [
            {
                "id": str(r.pk),
                "label": (
                    f"{r.domain} · {r.record_type}"
                    if mod == "dns"
                    else (f"{r.domain}:{r.port}" if mod == "ssl" else (r.url if mod == "security" else r.domain))
                ),
            }
            for r in choices[:50]
        ]

        if not allowed:
            rows.append(
                {
                    "module": mod,
                    "label": title,
                    "linked": False,
                    "applicable": False,
                    "restricted": False,
                    "needs_review": False,
                    "state": "not_applicable",
                    "state_label": None,
                    "key_value": "No aplica",
                    "module_href": route_path,
                    "linked_ids": [],
                    "candidates": [],
                    "detail": {"note": "Según protocolo o ejecutor Senti9"},
                }
            )
            continue

        if not valid:
            rows.append(
                {
                    "module": mod,
                    "label": title,
                    "linked": False,
                    "applicable": True,
                    "restricted": False,
                    "needs_review": needs_review,
                    "state": "degraded" if needs_review else "unlinked",
                    "state_label": None,
                    "key_value": "Revisar vínculo" if needs_review else "Sin cubrir",
                    "module_href": route_path,
                    "linked_ids": [],
                    "candidates": choice_items,
                    "detail": None,
                }
            )
            continue

        linked_mod_ids[mod] = [str(r.pk) for r in valid]
        for r in valid:
            linked_targets_for_activity.append((alert_type, str(r.pk)))

        classified_items = [
            res_map.get((alert_type, str(r.pk))) for r in valid
        ]
        classified_items = [c for c in classified_items if c is not None]
        worst_item = (
            min(classified_items, key=lambda c: SEVERITY_RANK.get(c.state, 9))
            if classified_items
            else None
        )
        row_state = worst_item.state if worst_item else "no_data"
        first = valid[0]

        detail: dict[str, Any] = {}
        key_value = worst_item.state_reason if worst_item else "Sin medición"
        mod_href = f"{route_path}?id={first.pk}"

        if mod == "ssl":
            days_rem = worst_item.meta.get("days_remaining") if worst_item else first.days_remaining
            if first.error_message:
                key_value = "Error TLS"
            elif not first.is_valid or (days_rem is not None and days_rem <= 0):
                key_value = f"vencido hace {abs(days_rem)} d" if days_rem is not None and days_rem <= 0 else "Inválido"
            elif days_rem is not None:
                key_value = f"vence en {days_rem} d"
                expiry_candidates.append({"module": "ssl", "label": "SSL", "days": days_rem, "state": row_state})
            detail = {
                "domain": first.domain,
                "port": first.port,
                "issuer": _format_issuer(first.issuer),
                "tls_version": first.tls_version or "—",
                "security_grade": first.security_grade or "—",
                "days_remaining": days_rem,
                "expiration_date": first.expiration_date.isoformat() if first.expiration_date else None,
                "is_valid": first.is_valid,
                "error_message": first.error_message or None,
                "san_domains": list(first.san_domains or [])[:8],
            }
        elif mod == "dns":
            n_rec = len(valid)
            key_value = f"{n_rec} {'registro' if n_rec == 1 else 'registros'}"
            rec_ids = [r.pk for r in valid]
            latest_changes = {
                ch.record_id: ch
                for ch in DNSChangeHistory.objects.filter(record_id__in=rec_ids).order_by("record_id", "-changed_at")
            }
            detail = {
                "records": [
                    {
                        "id": str(r.pk),
                        "domain": r.domain,
                        "record_type": r.record_type,
                        "values": _dns_values_list(r.value),
                        "ttl": r.ttl,
                        "is_rotating": bool(
                            res_map.get(("dns", str(r.pk))) and res_map[("dns", str(r.pk))].meta.get("is_rotating")
                        ),
                        "matches_expected": r.matches_expected,
                        "last_change_at": latest_changes[r.pk].changed_at.isoformat()
                        if r.pk in latest_changes
                        else None,
                    }
                    for r in valid
                ]
            }
        elif mod == "domain":
            days_dom = worst_item.meta.get("days_remaining") if worst_item else None
            if days_dom is not None:
                key_value = f"vencido hace {abs(days_dom)} d" if days_dom <= 0 else f"{days_dom} d"
                expiry_candidates.append({"module": "domain", "label": "Dominio", "days": days_dom, "state": row_state})
            else:
                key_value = "Sin fecha"
            raw_dnssec = (first.dnssec or "").strip().lower()
            dnssec_label = (
                "Firmado"
                if raw_dnssec in ("signed", "signeddelegation", "yes", "true")
                else ("Sin firmar" if raw_dnssec in ("unsigned", "no", "false", "") else first.dnssec)
            )
            detail = {
                "domain": first.domain,
                "registrar": first.registrar or "—",
                "days_remaining": days_dom,
                "expiration_date": (
                    first.expiration_date.isoformat()
                    if first.expiration_date
                    else (first.manual_expiration_date.isoformat() if first.manual_expiration_date else None)
                ),
                "auto_renew": first.auto_renew,
                "is_locked": first.is_locked,
                "dnssec": dnssec_label,
                "dnssec_signed": raw_dnssec in ("signed", "signeddelegation", "yes", "true"),
                "name_servers": list(first.name_servers or []),
                "error_message": first.error_message or None,
            }
        elif mod == "security":
            latest_res = first.results.order_by("-checked_at").first()
            missing = list(latest_res.headers_missing or []) if latest_res and not latest_res.error_message else []
            grade = (first.last_grade or "").strip().upper() or None
            score = round(first.last_score) if first.last_score is not None else None
            if latest_res and latest_res.error_message:
                key_value = "Sin respuesta"
            elif grade and score is not None:
                key_value = f"{grade} · {score}"
            elif score is not None:
                key_value = f"{score}/100"
            else:
                key_value = "Sin evaluación"
            headers_kpi = {
                "grade": grade,
                "score": score,
                "state": row_state,
                "has_csp": first.has_csp,
                "missing_headers": missing,
                "resource_id": str(first.pk),
            }
            detail = {
                "url": first.url,
                "grade": grade,
                "score": score,
                "has_hsts": first.has_hsts,
                "has_csp": first.has_csp,
                "has_xfo": first.has_xfo,
                "info_leak_detected": first.info_leak_detected,
                "server_header": first.server_header or None,
                "headers_missing": missing,
                "error_message": (latest_res.error_message or None) if latest_res else None,
            }

        rows.append(
            {
                "module": mod,
                "label": title,
                "linked": True,
                "applicable": True,
                "restricted": False,
                "needs_review": False,
                "state": row_state,
                "state_label": None,
                "key_value": key_value,
                "module_href": mod_href,
                "linked_ids": [str(r.pk) for r in valid],
                "candidates": choice_items,
                "detail": detail,
            }
        )

    next_expiry = min(expiry_candidates, key=lambda x: x["days"]) if expiry_candidates else None
    return rows, {"linked_targets": linked_targets_for_activity, "linked_mod_ids": linked_mod_ids, "headers": headers_kpi, "next_expiry": next_expiry}


def _build_verdict_and_activity(
    target: MonitoringTarget,
    user,
    classified: dict[str, Any],
    target_state: dict[str, Any],
    coverage_rows: list[dict[str, Any]],
    aux: dict[str, Any],
    since: datetime,
    now: datetime,
    outages: list[dict[str, Any]],
    series_first_ts: int,
    series_last_ts: int,
) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
    """Assemble Verdict Banner causes, chronological Actividad feed, and chart event pins."""
    org_id = target.organization_id
    capabilities = set(effective_permissions(user)) if user else set()
    linked_pairs: list[tuple[str, str]] = aux["linked_targets"]
    linked_mod_ids: dict[str, list[str]] = aux["linked_mod_ids"]
    res_map = classified["resource_by_target_key"]

    query_q = Q(pk__in=[])
    for kind, pk in linked_pairs:
        query_q |= Q(target_type=kind, target_id=pk)

    alerts = (
        list(Alert.objects.filter(query_q, organization_id=org_id).order_by("-triggered_at")[:50])
        if "alerts.read" in capabilities
        else []
    )
    alert_ids = [a.pk for a in alerts]
    inc_ids = IncidentAlert.objects.filter(
        alert_id__in=alert_ids,
        incident__organization_id=org_id,
    ).values("incident_id")
    incidents = (
        list(
            Incident.objects.filter(Q(pk__in=inc_ids) | query_q, organization_id=org_id)
            .select_related("assigned_to", "assigned_team")
            .prefetch_related("incident_alerts")
            .order_by("-opened_at")[:30]
        )
        if "incidents.read" in capabilities
        else []
    )
    open_incidents = [
        inc for inc in incidents if inc.status not in (Incident.Status.RESOLVED, Incident.Status.CLOSED)
    ]

    causes: list[dict[str, Any]] = []
    # 1. Endpoint's own non-healthy state
    if target_state["value"] in ("down", "degraded", "no_data"):
        causes.append(
            {
                "id": f"cause:uptime:{target.pk}",
                "module": "uptime",
                "severity": "down" if target_state["value"] == "down" else "degraded",
                "shape": "circle" if target_state["value"] == "down" else "triangle",
                "text": f"Sitio {'caído' if target_state['value'] == 'down' else 'degradado' if target_state['value'] == 'degraded' else 'sin datos'} · {target_state['reason']}",
                "since": target_state["since"],
                "actions": [
                    {"kind": "scan", "label": "Comprobar ahora"},
                ],
            }
        )

    # 2. Open incidents tied to endpoint or its linked coverage
    for inc in open_incidents:
        _, reason_es, badge, raw_title = _humanize_incident(inc)
        is_ack = inc.acknowledged_at is not None or inc.status in (
            Incident.Status.INVESTIGATING,
            Incident.Status.IDENTIFIED,
            Incident.Status.MITIGATED,
        )
        # If endpoint is currently healthy, downgrade open stale incident cause to amber warning
        sev = "warning" if target_state["value"] == "healthy" else ("danger" if inc.priority in ("critical", "high") else "warning")
        actions: list[dict[str, Any]] = []
        if not is_ack:
            actions.append(
                {
                    "kind": "acknowledge",
                    "label": "Reconocer",
                    "payload": {
                        "module": "uptime",
                        "resource_id": str(inc.target_id or target.pk),
                        "incident_id": str(inc.pk),
                    },
                }
            )
        actions.append({"kind": "link", "label": "Abrir", "href": f"/incidents?id={inc.pk}"})
        causes.append(
            {
                "id": f"cause:inc:{inc.pk}",
                "module": "incidents",
                "severity": "down" if sev == "danger" else "degraded",
                "shape": "triangle" if sev == "warning" else "octagon",
                "text": f"Incidente abierto · {reason_es}" if reason_es else "Incidente abierto",
                "badge": badge,
                "detail": raw_title,
                "since": _epoch_ms(inc.opened_at),
                "actions": actions,
            }
        )

    # 3. Linked SSL / DNS / Domain / Security issues
    for row in coverage_rows:
        mod = row["module"]
        if mod == "uptime" or not row["linked"]:
            continue
        if row["state"] in ("down", "degraded"):
            actions = (
                [{"kind": "expand_coverage", "label": "Qué hacer", "module": mod}]
                if mod == "security"
                else [
                    {"kind": "expand_coverage", "label": "Ver detalle", "module": mod},
                    {"kind": "link", "label": "Abrir módulo", "href": row["module_href"]},
                ]
            )
            causes.append(
                {
                    "id": f"cause:{mod}:{row['linked_ids'][0]}",
                    "module": mod,
                    "severity": row["state"],
                    "shape": "octagon" if row["state"] == "down" else "triangle",
                    "text": f"{row['label']} · {row['key_value']}",
                    "since": None,
                    "actions": actions,
                }
            )

    def _cause_sort_key(c):
        sev_order = 0 if c["severity"] == "down" else 1
        ts = c["since"] if c["since"] is not None else 9_999_999_999_999
        return (sev_order, ts)

    causes.sort(key=_cause_sort_key)

    # Verdict headline
    st_val = target_state["value"]
    if st_val == "paused":
        v_level, v_headline = "muted", "Monitoreo pausado"
    elif st_val == "maintenance":
        v_level, v_headline = "muted", "En ventana de mantenimiento"
    elif st_val == "down":
        v_level, v_headline = "danger", f"Sitio sin respuesta · {target_state['reason']}"
    elif st_val == "degraded":
        v_level, v_headline = "warning", f"Rendimiento degradado · {target_state['reason']}"
    elif st_val == "no_data":
        v_level, v_headline = "warning", f"Sin mediciones recientes · {target_state['reason']}"
    elif open_incidents:
        oldest_open = min(open_incidents, key=lambda x: x.opened_at)
        age_sec = max(60.0, (now - oldest_open.opened_at).total_seconds())
        v_level = "warning"
        v_headline = f"Responde con normalidad · incidente abierto sin actividad desde hace {_format_duration_es(age_sec)}"
    elif causes:
        has_red = any(c["severity"] == "down" for c in causes)
        v_level = "danger" if has_red else "warning"
        v_headline = "Responde con normalidad, pero requiere atención"
    else:
        v_level, v_headline = "healthy", "Todo en orden"

    verdict = {
        "level": v_level,
        "headline": v_headline,
        "causes": causes,
    }

    # --- Build unified single chronological Actividad timeline scoped to [since, now] ---
    timeline: list[dict[str, Any]] = []
    # State transitions for endpoint + linked resources
    tr_filters = Q(module="uptime", resource_id=target.pk)
    for mod in ("ssl", "dns", "domain", "security"):
        ids = linked_mod_ids.get(mod)
        if ids:
            tr_filters |= Q(module=mod, resource_id__in=ids)

    for tr in ResourceStateTransition.objects.filter(
        tr_filters,
        organization_id=org_id,
        transitioned_at__gte=since,
        transitioned_at__lte=now,
    ).order_by("-transitioned_at")[:60]:
        if tr.from_state == "no_data" and tr.to_state == "healthy":
            continue
        short_pin = (
            "Caída"
            if tr.to_state == "down"
            else ("Lento" if tr.to_state == "degraded" else "Recuperado")
        )
        timeline.append(
            {
                "id": f"tr:{tr.id}",
                "at": _epoch_ms(tr.transitioned_at),
                "module": tr.module,
                "module_label": _MODULE_LABELS.get(tr.module, tr.module),
                "to": tr.to_state,
                "short_label": short_pin,
                "title": f"{target.name if tr.module == 'uptime' else tr.resource_name} {_describe_transition(tr.module, tr.from_state, tr.to_state, tr.reason)}",
                "detail": tr.reason or None,
                "badge": None,
                "secondary": None,
                "href": f"/monitoring/{target.pk}" if tr.module == "uptime" else None,
            }
        )

    # Fused downtime outages in range (single chip per row; ongoing status stays inside title)
    for o in outages:
        timeline.append(
            {
                "id": o["id"],
                "at": o["at"],
                "module": "downtime",
                "module_label": "Interrupción",
                "to": "down",
                "short_label": "Interrupción",
                "title": f"Interrupción {'en curso' if o['ongoing'] else o['duration_formatted']} · {o['checks_failed']} fallos",
                "detail": o["message"],
                "badge": None,
                "secondary": o["duration_formatted"] if not o["ongoing"] else None,
                "href": None,
            }
        )

    # Incidents (opened/resolved inside range) — fold flapping badge into text so rows show 1 module chip
    for inc in incidents:
        res_name, reason_es, badge, raw_title = _humanize_incident(inc)
        badge_seg = f" · {badge}" if badge else ""
        if inc.opened_at and since <= inc.opened_at <= now:
            open_base = reason_es.capitalize() if reason_es else "Incidente abierto"
            timeline.append(
                {
                    "id": f"inc-open:{inc.id}",
                    "at": _epoch_ms(inc.opened_at),
                    "module": "incidents",
                    "module_label": "Incidentes",
                    "to": "down" if inc.priority in ("critical", "high") else "degraded",
                    "short_label": "Incidente",
                    "title": f"{open_base}{badge_seg} · {target.name}",
                    "detail": raw_title,
                    "badge": None,
                    "secondary": None,
                    "href": f"/incidents?id={inc.pk}",
                }
            )
        if inc.resolved_at and since <= inc.resolved_at <= now:
            dur = (
                _format_duration_es((inc.resolved_at - inc.opened_at).total_seconds())
                if inc.opened_at and inc.resolved_at > inc.opened_at
                else None
            )
            dur_seg = f" · abierto {dur}" if dur else ""
            timeline.append(
                {
                    "id": f"inc-res:{inc.id}",
                    "at": _epoch_ms(inc.resolved_at),
                    "module": "incidents",
                    "module_label": "Incidentes",
                    "to": "healthy",
                    "short_label": "Resuelto",
                    "title": f"Incidente resuelto{badge_seg}{dur_seg} · {target.name}",
                    "detail": inc.resolution_summary or raw_title,
                    "badge": None,
                    "secondary": None,
                    "href": f"/incidents?id={inc.pk}",
                }
            )

    # Alerts correlated or standalone inside range
    mod_by_tt = {
        "monitoring": "uptime",
        "ssl": "ssl",
        "dns": "dns",
        "domain": "domain",
        "security_headers": "security",
    }
    for al in alerts:
        is_resolved = al.status == Alert.Status.RESOLVED
        al_dt = (al.resolved_at or al.created_at) if is_resolved else al.created_at
        if not al_dt or not (since <= al_dt <= now):
            continue
        al_ms = _epoch_ms(al_dt)
        mod = mod_by_tt.get(al.target_type, "alerts")
        to_st = "healthy" if is_resolved else ("down" if al.severity == "critical" else "degraded")

        merged = False
        for ev in timeline:
            if ev["module"] == mod and ev["to"] == to_st and abs(ev["at"] - al_ms) <= 600_000:
                ev["secondary"] = "alerta resuelta" if is_resolved else "alerta disparada"
                merged = True
                break
        if merged:
            continue

        _, label_es, badge = _humanize_alert(al, is_resolved)
        badge_seg = f" · {badge}" if badge else ""
        timeline.append(
            {
                "id": f"alert:{al.id}",
                "at": al_ms,
                "module": mod,
                "module_label": _MODULE_LABELS.get(mod, "Alertas"),
                "to": to_st,
                "short_label": "Alerta",
                "title": f"{label_es.capitalize()}{badge_seg} · {target.name}",
                "detail": al.title,
                "badge": None,
                "secondary": "alerta resuelta" if is_resolved else "alerta disparada",
                "href": f"/alerts?id={al.pk}",
            }
        )

    # Linked DNS changes (excluding pure /24 or /48 rotations)
    dns_ids = linked_mod_ids.get("dns") or []
    if dns_ids:
        for ch in (
            DNSChangeHistory.objects.filter(
                record_id__in=dns_ids,
                changed_at__gte=since,
                changed_at__lte=now,
            )
            .select_related("record")
            .order_by("-changed_at")[:20]
        ):
            rec = ch.record
            if rec.record_type in ("A", "AAAA"):
                if DNSMonitorService._values_to_cidr_reference(ch.old_value) == DNSMonitorService._values_to_cidr_reference(ch.new_value):
                    continue
            timeline.append(
                {
                    "id": f"dns:{ch.id}",
                    "at": _epoch_ms(ch.changed_at),
                    "module": "dns",
                    "module_label": "DNS",
                    "to": "degraded" if rec.matches_expected is False else "healthy",
                    "short_label": "DNS",
                    "title": f"Cambio DNS ({rec.record_type}) en {rec.domain}",
                    "detail": f"{ch.old_value} -> {ch.new_value}" if ch.old_value else ch.new_value,
                    "badge": None,
                    "secondary": None,
                    "href": f"/dns?id={rec.pk}",
                }
            )

    # Linked Domain WHOIS changes
    dom_ids = linked_mod_ids.get("domain") or []
    if dom_ids:
        for ch in (
            DomainChangeHistory.objects.filter(
                domain_info_id__in=dom_ids,
                changed_at__gte=since,
                changed_at__lte=now,
            )
            .select_related("domain_info")
            .order_by("-changed_at")[:20]
        ):
            timeline.append(
                {
                    "id": f"dom:{ch.id}",
                    "at": _epoch_ms(ch.changed_at),
                    "module": "domain",
                    "module_label": "Dominio",
                    "to": "degraded",
                    "short_label": "Dominio",
                    "title": f"Cambio en dominio {ch.domain_info.domain} ({ch.field_name})",
                    "detail": f"{ch.old_value} -> {ch.new_value}" if ch.old_value else ch.new_value,
                    "badge": None,
                    "secondary": None,
                    "href": f"/domains?id={ch.domain_info.pk}",
                }
            )

    # Deployment markers linked to this target or global to the organization
    from .models import DeploymentMarker

    for dep in (
        DeploymentMarker.objects.filter(
            organization_id=org_id,
            deployed_at__gte=since,
            deployed_at__lte=now,
        )
        .filter(Q(target_type="monitoring", target_id=target.pk) | Q(target_id__isnull=True))
        .order_by("-deployed_at")[:20]
    ):
        env_seg = f" ({dep.environment})" if dep.environment else ""
        commit_seg = f" · {dep.commit_sha[:7]}" if dep.commit_sha else ""
        detail_parts = [p for p in [dep.summary, f"por {dep.author}" if dep.author else ""] if p]
        timeline.append(
            {
                "id": f"deploy:{dep.id}",
                "at": _epoch_ms(dep.deployed_at),
                "module": "deployments",
                "module_label": "Despliegues",
                "to": "info",
                "short_label": f"Deploy {dep.version[:16]}",
                "title": f"Despliegue {dep.version}{env_seg}{commit_seg}",
                "detail": " · ".join(detail_parts) or dep.service_name or target.name,
                "badge": dep.environment or None,
                "secondary": dep.source or None,
                "href": dep.url or None,
            }
        )

    timeline.sort(key=lambda e: e["at"], reverse=True)

    # Chart event markers: every vertical marker MUST have a real non-empty short label
    chart_events = [
        {
            "id": ev["id"],
            "at": ev["at"],
            "to": ev["to"],
            "label": ev["short_label"],
            "title": ev["title"],
            "href": ev["href"],
        }
        for ev in timeline
        if series_first_ts <= ev["at"] <= series_last_ts and ev.get("short_label")
    ][:12]

    # Audit config changes collapsed separately from operational events (resolve legacy coverage entries)
    logs_qs = (
        AuditLog.objects.none()
        if (user is None or uses_custom_permissions(user))
        else AuditLog.objects.filter(
            organization_id=org_id,
            metadata__target_id=str(target.pk),
            timestamp__gte=since,
            timestamp__lte=now,
        ).order_by("-timestamp")[:25]
    )
    raw_logs = list(logs_qs.values("id", "description", "metadata", "timestamp"))
    cov_ids_by_mod: dict[str, set[str]] = {"ssl": set(), "dns": set(), "domain": set(), "security": set()}
    for item in raw_logs:
        cov_meta = (item.get("metadata") or {}).get("coverage")
        if isinstance(cov_meta, dict):
            for mod in cov_ids_by_mod:
                ids = cov_meta.get(mod)
                if isinstance(ids, list):
                    cov_ids_by_mod[mod].update(str(x) for x in ids if x)

    bulk_maps = {
        "ssl": SSLCertificate.objects.filter(organization_id=org_id, pk__in=cov_ids_by_mod["ssl"]).in_bulk(field_name="id") if cov_ids_by_mod["ssl"] else {},
        "dns": DNSRecord.objects.filter(organization_id=org_id, pk__in=cov_ids_by_mod["dns"]).in_bulk(field_name="id") if cov_ids_by_mod["dns"] else {},
        "domain": DomainInfo.objects.filter(organization_id=org_id, pk__in=cov_ids_by_mod["domain"]).in_bulk(field_name="id") if cov_ids_by_mod["domain"] else {},
        "security": SecurityHeaderTarget.objects.filter(organization_id=org_id, pk__in=cov_ids_by_mod["security"]).in_bulk(field_name="id") if cov_ids_by_mod["security"] else {},
    }
    str_bulk = {mod: {str(k): v for k, v in mp.items()} for mod, mp in bulk_maps.items()}

    config_changes = []
    for item in raw_logs:
        desc = str(item["description"] or "")
        cov_meta = (item.get("metadata") or {}).get("coverage")
        if isinstance(cov_meta, dict) and desc in ("Cobertura del endpoint actualizada.", "Cobertura del sitio actualizada."):
            resolved_meta = {}
            for mod, raw_ids in cov_meta.items():
                if mod in str_bulk and isinstance(raw_ids, list):
                    objs = [str_bulk[mod][str(x)] for x in raw_ids if str(x) in str_bulk[mod]]
                    resolved_meta[mod] = objs
            if resolved_meta:
                desc = format_coverage_audit_description(resolved_meta)
        desc = desc.replace("del endpoint", "del sitio").replace("el endpoint", "el sitio")
        config_changes.append(
            {
                "id": str(item["id"]),
                "description": desc,
                "timestamp": item["timestamp"].isoformat() if item["timestamp"] else None,
            }
        )

    activity = {
        "timeline": timeline,
        "config_changes": config_changes,
    }
    return verdict, activity, chart_events


def build_endpoint_overview(
    target: MonitoringTarget,
    user,
    range_key: str = "24h",
    bypass_cache: bool = False,
    now=None,
    request=None,
) -> dict[str, Any]:
    """Assemble the complete Endpoint 360 payload cached per target/range/capabilities."""
    range_key = range_key if range_key in RANGE_CONFIG else "24h"
    caps = sorted(effective_permissions(user)) if user else []
    perm_sig = hashlib.sha1(",".join(caps).encode("utf-8")).hexdigest()[:12]
    ver = int(cache.get(_ver_key(target.organization_id, target.pk)) or 0)
    c_key = f"endpoint_ov_v1:{target.organization_id}:{target.pk}:{ver}:{range_key}:{perm_sig}"
    use_cache = now is None

    if not bypass_cache and use_cache:
        cached = cache.get(c_key)
        if cached is not None:
            if target.target_type == "heartbeat":
                cached = {**cached, "endpoint": {**cached["endpoint"], "heartbeat_url": build_heartbeat_url(target, request)}}
            return cached

    now = now or timezone.now()
    classified = classify_organization_resources(target.organization_id, now=now)
    cls_res = classified["resource_by_target_key"].get(("monitoring", str(target.pk)))
    if cls_res is not None:
        target_state = {
            "value": cls_res.state,
            "since": cls_res.state_since,
            "reason": cls_res.state_reason,
            "is_stale": cls_res.is_stale,
        }
    else:
        target_state = {
            "value": "paused" if not target.enabled else "no_data",
            "since": None,
            "reason": "pausado" if not target.enabled else "sin mediciones aún",
            "is_stale": False,
        }

    metrics = _build_series_and_availability(target, range_key, now)

    # If the resource is currently healthy but experienced an unmonitored gap more recently
    # than its recorded transition timestamp, mark continuity transparently ("datos desde ...").
    latest_gap_to = metrics.get("latest_gap_to_ms")
    cont_since = metrics.get("continuous_data_since")
    state_since = target_state["since"]
    if (
        target_state["value"] == "healthy"
        and latest_gap_to is not None
        and (state_since is None or latest_gap_to > state_since)
    ):
        target_state["since_prefix"] = "datos desde"
        target_state["since"] = cont_since
    else:
        target_state["since_prefix"] = "desde"

    coverage_rows, aux = _evaluate_coverage_rows(
        target, user, classified, metrics["latency"]["p95_ms"], target_state, metrics["availability"]
    )

    series = metrics["series"]
    first_ts = series[0]["ts"] if series else int(metrics["since"].timestamp() * 1000)
    last_end_ts = (series[-1]["ts"] + metrics["bucket_seconds"] * 1000) if series else int(now.timestamp() * 1000)

    verdict, activity, chart_events = _build_verdict_and_activity(
        target=target,
        user=user,
        classified=classified,
        target_state=target_state,
        coverage_rows=coverage_rows,
        aux=aux,
        since=metrics["since"],
        now=now,
        outages=metrics["outages"],
        series_first_ts=first_ts,
        series_last_ts=last_end_ts,
    )

    channels = list(
        NotificationChannel.objects.filter(organization_id=target.organization_id, enabled=True)
        .values("id", "name", "channel_type", "enabled")
        .order_by("name")
    )

    daily_30d = _build_daily_30d(target, now)
    headers_kpi = aux["headers"]
    next_expiry = aux["next_expiry"]

    can_edit = bool(user and (user.is_staff or user.is_superuser or "monitoring.update" in caps))
    headers_display = (
        mask_request_headers(target.custom_headers or {}) if can_edit else {}
    )
    plan_min_interval = int(target.organization.get_plan_limits().get("min_check_interval_seconds", 60))
    total_checks_count = MonitoringCheck.objects.filter(target_id=target.pk).count()
    interval_choices = (
        heartbeat_interval_options(plan_min_interval, target.interval)
        if target.target_type == "heartbeat"
        else check_interval_options(plan_min_interval, target.interval)
    )

    payload = {
        "range": range_key,
        "generated_at": _epoch_ms(now),
        "endpoint": {
            "id": str(target.pk),
            "name": target.name,
            "url": target.endpoint,
            "target_type": target.target_type,
            "method": target.http_method or "GET",
            "expected_status": target.expected_status,
            "interval_s": int(target.interval or 60),
            "allowed_intervals": interval_choices,
            "total_checks_count": total_checks_count,
            "keyword_text": target.keyword_text or "",
            "keyword_condition": target.keyword_condition or "contains",
            "heartbeat_grace_seconds": int(target.heartbeat_grace_seconds or 0),
            "last_heartbeat_at": _epoch_ms(target.last_heartbeat_at),
            "heartbeat_url": build_heartbeat_url(target, request),
            "max_latency_ms": int(target.max_latency_ms or 2000),
            "timeout_s": 10,
            "alert_after_failures": int(target.alert_after_failures or 2),
            "custom_headers": headers_display,
            "request_body": target.request_body if can_edit else "",
            "origin": "agent" if target.runner_type == "agent" else "cloud",
            "agent_probe_id": str(target.agent_probe_id) if target.agent_probe_id else None,
            "agent_probe_name": target.agent_probe.name if target.agent_probe else None,
            "enabled": bool(target.enabled),
            "paused": not bool(target.enabled),
            "destinations_count": len(channels),
            "scan_availability": availability(target, user, now=now),
        },
        "state": target_state,
        "verdict": verdict,
        "kpis": {
            "availability": metrics["availability"],
            "latency_p95_ms": metrics["latency"]["p95_ms"],
            "latency_p50_ms": metrics["latency"]["p50_ms"],
            "latency_delta_pct": metrics["latency"]["p95_delta_pct"],
            "latency_n": metrics["latency"]["n"],
            "latency_sample_warning": metrics["latency"]["sample_warning"],
            "latency_limit_ms": metrics["latency"]["limit_ms"],
            "next_expiry": next_expiry,
            "headers": {
                "grade": headers_kpi.get("grade"),
                "score": headers_kpi.get("score"),
                "state": headers_kpi.get("state", "no_data"),
            },
        },
        "series": {
            "bucket_seconds": metrics["bucket_seconds"],
            "latency_limit_ms": target.max_latency_ms,
            "buckets": series,
            "gaps": metrics["gaps"],
            "events": chart_events,
        },
        "daily_30d": daily_30d,
        "coverage": coverage_rows,
        "activity": activity,
        "destinations": [
            {
                "id": str(c["id"]),
                "name": c["name"],
                "channel_type": c["channel_type"],
                "enabled": bool(c["enabled"]),
            }
            for c in channels
        ],
        "last_check_at": _epoch_ms(target.last_checked_at),
    }

    if use_cache:
        cache.set(c_key, payload, timeout=_CACHE_TTL_SECONDS)
    return payload


def _encode_cursor(dt_val: datetime, pk) -> str:
    raw = json.dumps({"ts": dt_val.isoformat(), "id": str(pk)}).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def _decode_cursor(raw_cursor: str | None) -> tuple[datetime, str] | None:
    if not raw_cursor:
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(raw_cursor.encode("ascii")).decode("utf-8"))
        ts = datetime.fromisoformat(str(data["ts"]).replace("Z", "+00:00"))
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=dt_timezone.utc)
        return ts, str(data["id"])
    except Exception:
        return None


def get_endpoint_checks_cursor(
    target: MonitoringTarget,
    range_key: str = "24h",
    status_filter: str = "all",
    raw_cursor: str | None = None,
    raw_limit: Any = None,
) -> dict[str, Any]:
    """Return cursor-paginated MonitoringCheck rows and exact status counts for the active range."""
    range_key = range_key if range_key in RANGE_CONFIG else "24h"
    limit = parse_bounded_int(raw_limit, default=25, min_value=1, max_value=100, param_name="limit")
    total_seconds, _ = RANGE_CONFIG[range_key]
    since = timezone.now() - timedelta(seconds=total_seconds)

    base_qs = MonitoringCheck.objects.filter(target_id=target.pk, checked_at__gte=since)
    agg = base_qs.aggregate(
        all=Count("id"),
        ok=Count("id", filter=Q(status="up")),
        slow=Count("id", filter=Q(status="slow")),
        fail=Count("id", filter=Q(status__in=("down", "error"))),
    )
    counts = {k: int(agg[k] or 0) for k in ("all", "ok", "slow", "fail")}

    qs = base_qs
    st = (status_filter or "all").strip().lower()
    if st == "ok":
        qs = qs.filter(status="up")
    elif st == "slow":
        qs = qs.filter(status="slow")
    elif st == "fail":
        qs = qs.filter(status__in=("down", "error"))

    cursor = _decode_cursor(raw_cursor)
    if cursor is not None:
        c_ts, c_id = cursor
        qs = qs.filter(Q(checked_at__lt=c_ts) | (Q(checked_at=c_ts) & Q(id__lt=c_id)))

    rows = list(qs.order_by("-checked_at", "-id")[: limit + 1])
    has_more = len(rows) > limit
    page_rows = rows[:limit]
    next_cursor = _encode_cursor(page_rows[-1].checked_at, page_rows[-1].id) if has_more and page_rows else None

    items = []
    for chk in page_rows:
        pres = check_presentation(chk)
        det = chk.details if isinstance(chk.details, dict) else {}
        items.append(
            {
                "id": str(chk.id),
                "status": chk.status,
                "latency": round(chk.latency, 1) if chk.latency is not None else None,
                "checked_at": chk.checked_at.isoformat(),
                "http_status": det.get("status_code"),
                "expected_status": det.get("expected_status") or target.expected_status,
                "applied_max_latency_ms": pres["applied_max_latency_ms"] or target.max_latency_ms,
                "diagnostic": pres["diagnostic"],
                "details": det,
            }
        )

    return {
        "range": range_key,
        "status": st,
        "counts": counts,
        "items": items,
        "next_cursor": next_cursor,
        "has_more": has_more,
    }
