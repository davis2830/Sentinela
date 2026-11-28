"""Coverage-weighted availability and successful-only p50/p95 latency time-series.

Rules:
- Only Uptime (MonitoringCheck) and API Checks (APICheckResult) enter availability & latency.
- Bucket sizes: 1h -> 60s (1 min), 6h -> 300s (5 min), 24h -> 900s (15 min), 7d -> 3600s (1 h).
- Weighted by time covered per check (not raw check count), excluding MaintenanceWindow(exclude_from_sla=True).
- Latency p50 & p95 computed ONLY from successful responses (up/slow for Uptime; pass/slow for API).
- Previous period p95 computed over [since - delta, since] for real ▲/▼ % delta.
- Sends ONLY UTC epoch ms `ts` per bucket (no pre-formatted `time` string).
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import timedelta
from typing import Any

from django.utils import timezone

from api_checks.models import APICheckResult, APICheckTarget
from maintenance.models import MaintenanceWindow
from monitoring.models import MonitoringCheck, MonitoringTarget

RANGE_CONFIG: dict[str, tuple[int, int]] = {
    # range_key: (total_seconds, bucket_seconds)
    "1h": (3600, 60),
    "6h": (21600, 300),
    "24h": (86400, 900),
    "7d": (604800, 3600),
}


def _percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(float(ordered[0]), 1)
    k = (len(ordered) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return round(float(ordered[int(k)]), 1)
    val = ordered[f] * (c - k) + ordered[c] * (k - f)
    return round(float(val), 1)


def _load_sla_maintenance_intervals(organization_id, since, until) -> tuple[list[tuple[float, float]], dict[tuple[str, str], list[tuple[float, float]]]]:
    """Return (global_intervals, per_(mtype, rid)_intervals) of SLA-excluded maintenance windows."""
    global_iv: list[tuple[float, float]] = []
    scoped_iv: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)

    windows = (
        MaintenanceWindow.objects.filter(
            organization_id=organization_id,
            exclude_from_sla=True,
            end_time__gte=since,
            start_time__lte=until,
        )
        .exclude(status=MaintenanceWindow.Status.CANCELLED)
        .prefetch_related("targets")
    )
    for win in windows:
        iv = (win.start_time.timestamp(), win.end_time.timestamp())
        targets = list(win.targets.all())
        if not targets:
            global_iv.append(iv)
            continue
        for wt in targets:
            if wt.target_type == "all":
                global_iv.append(iv)
            elif wt.target_id is None:
                scoped_iv[(wt.target_type, "*")].append(iv)
            else:
                scoped_iv[(wt.target_type, str(wt.target_id))].append(iv)
    return global_iv, scoped_iv


def _is_in_intervals(ts: float, global_iv: list[tuple[float, float]], scoped_iv: dict[tuple[str, str], list[tuple[float, float]]], mtype: str, rid: str) -> bool:
    for s, e in global_iv:
        if s <= ts <= e:
            return True
    for key in ((mtype, "*"), (mtype, rid)):
        for s, e in scoped_iv.get(key, ()):
            if s <= ts <= e:
                return True
    return False


def build_dashboard_timeseries(
    organization_id,
    range_key: str = "6h",
    module_filter: str | None = None,
    now=None,
) -> dict[str, Any]:
    """Compute time-weighted availability, downtime minutes, coverage %, p50/p95 series, and prev p95."""
    now = now or timezone.now()
    if range_key not in RANGE_CONFIG:
        range_key = "6h"
    total_seconds, bucket_seconds = RANGE_CONFIG[range_key]
    since = now - timedelta(seconds=total_seconds)
    prev_since = since - timedelta(seconds=total_seconds)

    include_uptime = module_filter in (None, "", "uptime")
    include_api = module_filter in (None, "", "api")

    start_epoch = int(since.timestamp() // bucket_seconds * bucket_seconds)
    end_epoch = int(now.timestamp())
    bucket_epochs = list(range(start_epoch, end_epoch + 1, bucket_seconds))
    if not bucket_epochs:
        bucket_epochs = [start_epoch]

    # Per-bucket accumulators (seconds weighted by check coverage + successful-only latencies + peak attribution)
    buckets = {
        ep: {
            "ok_sec": 0.0,
            "degraded_sec": 0.0,
            "fail_sec": 0.0,
            "maint_sec": 0.0,
            "ok_count": 0,
            "degraded_count": 0,
            "fail_count": 0,
            "maint_count": 0,
            "ok_lats": [],
            "peak_ms": None,
            "peak_resource": None,
            "peak_ts": None,
        }
        for ep in bucket_epochs
    }

    def _bucket_for(ts: float) -> int:
        ep = int(ts // bucket_seconds * bucket_seconds)
        if ep in buckets:
            return ep
        if ep < bucket_epochs[0]:
            return bucket_epochs[0]
        return bucket_epochs[-1]

    global_iv, scoped_iv = _load_sla_maintenance_intervals(organization_id, since, now)

    uptime_targets = {}
    api_targets = {}
    if include_uptime:
        for row in MonitoringTarget.objects.filter(
            organization_id=organization_id, enabled=True
        ).values("id", "name", "interval", "max_latency_ms", "created_at"):
            uptime_targets[str(row["id"])] = row
    if include_api:
        for row in APICheckTarget.objects.filter(
            organization_id=organization_id, enabled=True
        ).values("id", "name", "check_interval", "expected_response_time_ms", "created_at"):
            api_targets[str(row["id"])] = row

    all_ok_lats: list[float] = []
    uptime_ok_lats: list[float] = []
    api_ok_lats: list[float] = []
    prev_ok_lats: list[float] = []

    total_ok_sec = 0.0
    total_degraded_sec = 0.0
    total_fail_sec = 0.0
    total_maint_sec = 0.0
    failing_resources: set[str] = set()

    # Expected total observed resource-seconds for coverage %
    since_ts = since.timestamp()
    now_ts = now.timestamp()
    expected_observed_sec = 0.0
    for info in list(uptime_targets.values()) + list(api_targets.values()):
        created_ts = info["created_at"].timestamp() if info.get("created_at") else since_ts
        active_start = max(since_ts, created_ts)
        if now_ts > active_start:
            expected_observed_sec += now_ts - active_start

    # Helper to accumulate checks for a set of targets with real time-coverage weighting
    def _ingest_checks(rows_by_target: dict[str, list[tuple[float, str, float | None]]], targets_meta: dict[str, dict], mtype: str, is_api: bool):
        nonlocal total_ok_sec, total_degraded_sec, total_fail_sec, total_maint_sec
        for rid, samples in rows_by_target.items():
            samples.sort(key=lambda x: x[0])
            meta = targets_meta.get(rid) or {}
            cadence = float(meta.get("check_interval" if is_api else "interval") or 60)
            max_cover = max(cadence * 1.5, 90.0)

            for idx, (ts, st, lat) in enumerate(samples):
                if idx + 1 < len(samples):
                    gap = samples[idx + 1][0] - ts
                    cover = min(max(gap, 1.0), max_cover)
                else:
                    cover = min(max(now_ts - ts, 1.0), cadence)

                b = buckets[_bucket_for(ts)]
                if _is_in_intervals(ts, global_iv, scoped_iv, mtype, rid):
                    b["maint_sec"] += cover
                    b["maint_count"] += 1
                    total_maint_sec += cover
                    continue

                if is_api:
                    is_ok = st == "pass"
                    is_deg = st in ("slow", "rate_limited")
                    lat_eligible = st in ("pass", "slow")
                else:
                    is_ok = st == "up"
                    is_deg = st == "slow"
                    lat_eligible = st in ("up", "slow")

                if is_ok:
                    b["ok_sec"] += cover
                    b["ok_count"] += 1
                    total_ok_sec += cover
                elif is_deg:
                    b["degraded_sec"] += cover
                    b["degraded_count"] += 1
                    total_degraded_sec += cover
                else:
                    b["fail_sec"] += cover
                    b["fail_count"] += 1
                    total_fail_sec += cover
                    failing_resources.add(f"{mtype}:{rid}")

                if lat_eligible and lat is not None and lat >= 0:
                    f_lat = float(lat)
                    b["ok_lats"].append(f_lat)
                    if b["peak_ms"] is None or f_lat > b["peak_ms"]:
                        b["peak_ms"] = round(f_lat, 1)
                        b["peak_resource"] = meta.get("name") or None
                        b["peak_ts"] = int(ts * 1000)
                    all_ok_lats.append(f_lat)
                    if is_api:
                        api_ok_lats.append(f_lat)
                    else:
                        uptime_ok_lats.append(f_lat)

    # Current window queries
    if include_uptime:
        u_rows: dict[str, list[tuple[float, str, float | None]]] = defaultdict(list)
        for chk in MonitoringCheck.objects.filter(
            target__organization_id=organization_id,
            checked_at__gte=since,
            checked_at__lte=now,
        ).values_list("target_id", "checked_at", "status", "latency"):
            u_rows[str(chk[0])].append((chk[1].timestamp(), (chk[2] or "").lower(), chk[3]))
        _ingest_checks(u_rows, uptime_targets, "monitoring", is_api=False)

        # Previous window latencies (successful only)
        for lat in MonitoringCheck.objects.filter(
            target__organization_id=organization_id,
            checked_at__gte=prev_since,
            checked_at__lt=since,
            status__in=["up", "slow"],
            latency__isnull=False,
        ).values_list("latency", flat=True):
            if lat >= 0:
                prev_ok_lats.append(float(lat))

    if include_api:
        a_rows: dict[str, list[tuple[float, str, float | None]]] = defaultdict(list)
        for res in APICheckResult.objects.filter(
            target__organization_id=organization_id,
            checked_at__gte=since,
            checked_at__lte=now,
        ).values_list("target_id", "checked_at", "status", "response_time_ms"):
            a_rows[str(res[0])].append((res[1].timestamp(), (res[2] or "").lower(), res[3]))
        _ingest_checks(a_rows, api_targets, "api_check", is_api=True)

        for lat in APICheckResult.objects.filter(
            target__organization_id=organization_id,
            checked_at__gte=prev_since,
            checked_at__lt=since,
            status__in=["pass", "slow"],
            response_time_ms__isnull=False,
        ).values_list("response_time_ms", flat=True):
            if lat >= 0:
                prev_ok_lats.append(float(lat))

    # Build bucket series (UTC epoch ms only — no pre-formatted `time`)
    # Also distinguish two empty-bucket types:
    # - "no_data": no enabled targets existed yet at that bucket
    # - "stopped": enabled targets existed and contiguous gap > 3 * min_cadence
    all_targets_meta = list(uptime_targets.values()) + list(api_targets.values())
    target_created_epochs = [
        info["created_at"].timestamp() for info in all_targets_meta if info.get("created_at")
    ]
    earliest_target_ts = min(target_created_epochs) if target_created_epochs else None
    cadences = [
        float(info.get("check_interval") or info.get("interval") or 60)
        for info in all_targets_meta
    ]
    min_cadence = min(cadences) if cadences else 60.0
    stopped_gap_threshold_sec = max(3.0 * min_cadence, float(bucket_seconds) * 2.0, 180.0)

    series: list[dict[str, Any]] = []
    for ep in bucket_epochs:
        b = buckets[ep]
        n = b["ok_count"] + b["degraded_count"] + b["fail_count"] + b["maint_count"]
        series.append(
            {
                "ts": ep * 1000,
                "ok": b["ok_count"],
                "degraded": b["degraded_count"],
                "fail": b["fail_count"],
                "maintenance": b["maint_count"],
                "ok_sec": round(b["ok_sec"], 1),
                "degraded_sec": round(b["degraded_sec"], 1),
                "fail_sec": round(b["fail_sec"], 1),
                "maint_sec": round(b["maint_sec"], 1),
                "n": n,
                "p50": _percentile(b["ok_lats"], 50),
                "p95": _percentile(b["ok_lats"], 95),
                "peak_ms": b["peak_ms"],
                "peak_resource": b["peak_resource"],
                "peak_ts": b["peak_ts"],
                "gap_type": None,
                "gap_from_ts": None,
                "gap_to_ts": None,
            }
        )

    # Classify contiguous empty runs into "no_data" vs "stopped"
    stopped_gaps: list[dict[str, int]] = []
    if all_targets_meta and earliest_target_ts is not None:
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

            # Determine sub-portion where at least one active target already existed
            run_from_sec = bucket_epochs[run_start]
            run_to_sec = bucket_epochs[run_end] + bucket_seconds
            active_run_indices = [
                k for k in range(run_start, run_end + 1)
                if (bucket_epochs[k] + bucket_seconds) > earliest_target_ts
            ]
            for k in range(run_start, run_end + 1):
                series[k]["gap_type"] = "no_data"

            if active_run_indices:
                a_start = active_run_indices[0]
                a_end = active_run_indices[-1]
                gap_from_sec = bucket_epochs[a_start]
                gap_to_sec = min(end_epoch, bucket_epochs[a_end] + bucket_seconds)
                gap_duration = gap_to_sec - gap_from_sec
                if gap_duration >= stopped_gap_threshold_sec:
                    gap_from_ms = gap_from_sec * 1000
                    gap_to_ms = gap_to_sec * 1000
                    stopped_gaps.append({"from_ts": gap_from_ms, "to_ts": gap_to_ms})
                    for k in active_run_indices:
                        series[k]["gap_type"] = "stopped"
                        series[k]["gap_from_ts"] = gap_from_ms
                        series[k]["gap_to_ts"] = gap_to_ms
    else:
        for item in series:
            if item["n"] == 0:
                item["gap_type"] = "no_data"

    primary_stopped_gap = (
        max(stopped_gaps, key=lambda g: g["to_ts"] - g["from_ts"]) if stopped_gaps else None
    )

    eligible_sec = total_ok_sec + total_degraded_sec + total_fail_sec
    availability = (
        round(((total_ok_sec + total_degraded_sec) / eligible_sec) * 100.0, 2)
        if eligible_sec > 0
        else None
    )
    downtime_min = round(total_fail_sec / 60.0, 1) if eligible_sec > 0 else 0.0
    observed_sec = eligible_sec + total_maint_sec
    coverage_pct = (
        min(100.0, round((observed_sec / expected_observed_sec) * 100.0, 1))
        if expected_observed_sec > 0
        else None
    )

    p50_ms = _percentile(all_ok_lats, 50)
    p95_ms = _percentile(all_ok_lats, 95)
    p95_prev_ms = _percentile(prev_ok_lats, 95)
    p95_delta_pct = (
        round(((p95_ms - p95_prev_ms) / p95_prev_ms) * 100.0, 1)
        if p95_ms is not None and p95_prev_ms is not None and p95_prev_ms > 0
        else None
    )

    # Latency limit only meaningful when filtered to a single module with uniform or clear threshold
    latency_limit_ms: int | None = None
    if module_filter == "uptime" and uptime_targets:
        limits = [int(v["max_latency_ms"]) for v in uptime_targets.values() if v.get("max_latency_ms")]
        if limits:
            latency_limit_ms = min(limits)
    elif module_filter == "api" and api_targets:
        limits = [int(v["expected_response_time_ms"]) for v in api_targets.values() if v.get("expected_response_time_ms")]
        if limits:
            latency_limit_ms = min(limits)

    # Per-module stats for module strip preventive subtitle
    api_checks_count = sum(1 for _ in api_ok_lats)
    uptime_p95 = _percentile(uptime_ok_lats, 95)
    api_p95 = _percentile(api_ok_lats, 95)
    api_total_in_range = (
        APICheckResult.objects.filter(
            target__organization_id=organization_id,
            checked_at__gte=since,
            checked_at__lte=now,
        ).count()
        if include_api
        else 0
    )
    api_success_rate = (
        round((api_checks_count / api_total_in_range) * 100.0, 1)
        if api_total_in_range > 0
        else None
    )

    return {
        "range": range_key,
        "bucket_seconds": bucket_seconds,
        "availability": availability,
        "downtime_min": downtime_min,
        "downtime_resources": len(failing_resources),
        "coverage_pct": coverage_pct,
        "p50_ms": p50_ms,
        "p95_ms": p95_ms,
        "p95_prev_ms": p95_prev_ms,
        "p95_delta_pct": p95_delta_pct,
        "latency_n": len(all_ok_lats),
        "p95_by_module": {
            "uptime": uptime_p95,
            "api": api_p95,
        },
        "api_success_rate": api_success_rate,
        "latency_limit_ms": latency_limit_ms,
        "stopped_gaps": stopped_gaps,
        "primary_stopped_gap": primary_stopped_gap,
        "series": series,
    }
