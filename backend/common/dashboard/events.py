"""Real state change events ('Cambios recientes') and upcoming expirations ('Próximos vencimientos')."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone as dt_timezone
from typing import Any

from django.utils import timezone

from alerts.models import Alert
from common.dashboard.timeseries import RANGE_CONFIG
from common.models import ResourceStateTransition
from dns_monitor.models import DNSChangeHistory
from dns_monitor.services import DNSMonitorService
from domain.models import DomainChangeHistory, DomainInfo
from incidents.models import Incident
from maintenance.models import MaintenanceWindow
from ssl_monitor.models import SSLCertificate


def _epoch_ms(dt) -> int:
    return int(dt.timestamp() * 1000)


def _format_duration_es(seconds: float) -> str:
    total_min = max(1, int(round(seconds / 60.0)))
    if total_min < 60:
        return f"{total_min} min"
    hrs = total_min // 60
    rem_min = total_min % 60
    if hrs < 24:
        return f"{hrs} h {rem_min} min" if rem_min else f"{hrs} h"
    days = hrs // 24
    rem_hrs = hrs % 24
    return f"{days} d {rem_hrs} h" if rem_hrs else f"{days} d"


def _describe_transition(module: str, from_state: str, to_state: str, reason: str) -> str:
    if module == "guardian":
        return "se conectó" if to_state == "healthy" else "se desconectó"
    if to_state == "down":
        return f"cayó ({reason})" if reason else "cayó"
    if to_state == "degraded":
        return f"se degradó ({reason})" if reason else "se degradó"
    if to_state == "healthy" and from_state in ("down", "degraded"):
        return "se recuperó"
    if to_state == "healthy":
        return "pasó a operativo"
    return f"pasó a {to_state}"


def _parse_system_title(raw_title: str, fallback_resource: str = "") -> tuple[str, str, str | None]:
    """Parse English system alert/incident titles into (resource, reason_es, badge)."""
    raw = (raw_title or "").strip()
    cleaned = re.sub(r"^Incidente:\s*", "", raw, flags=re.IGNORECASE).strip()
    badge: str | None = None
    if re.search(r"\[FLAPPING\]", cleaned, flags=re.IGNORECASE):
        badge = "Inestable"
        cleaned = re.sub(r"\[FLAPPING\]\s*", "", cleaned, flags=re.IGNORECASE).strip()

    resource = (fallback_resource or "").strip()
    reason = ""

    patterns = [
        (r"^(?:Target is down|Recurso caído):\s*(.+)$", "sin respuesta"),
        (r"^(?:API check failed|Fallo en endpoint API):\s*(.+)$", "fallo de API"),
        (r"^(?:Slow response time|Respuesta lenta):\s*(.+)$", "respuesta lenta"),
        (r"^(?:High latency|Alta latencia(?:\s+API|\s+DNS)?):\s*(.+)$", "latencia alta"),
        (r"^(?:SSL certificate expiring|Certificado SSL por vencer):\s*(.+)$", "certificado por vencer"),
        (r"^(?:SSL certificate expired|Certificado SSL vencido|Certificado SSL inválido):\s*(.+)$", "certificado inválido"),
        (r"^(?:Domain expiring|Dominio por vencer):\s*(.+)$", "dominio por vencer"),
        (r"^(?:DNS record changed|Cambio en registro DNS|DNS fuera de referencia):\s*(.+)$", "cambio DNS"),
    ]
    for pat, es_reason in patterns:
        m = re.match(pat, cleaned, flags=re.IGNORECASE)
        if m:
            extracted = m.group(1).strip()
            if not resource:
                resource = extracted
            reason = es_reason
            break

    if not resource:
        if " · " in cleaned:
            parts = cleaned.split(" · ", 1)
            resource = parts[0].strip()
            reason = parts[1].strip()
        else:
            resource = cleaned or "Recurso"

    return resource, reason, badge


def _humanize_incident(inc: Incident) -> tuple[str, str, str | None, str]:
    raw = (inc.title or "").strip()
    resource, reason, badge = _parse_system_title(raw, inc.impacted_service or "")
    return resource, reason, badge, raw


def _humanize_alert(al: Alert, resolved: bool) -> tuple[str, str, str | None]:
    resource, reason, badge = _parse_system_title(al.title or "")
    if resolved:
        if reason in ("respuesta lenta", "latencia alta"):
            label = "lentitud resuelta"
        elif reason == "sin respuesta":
            label = "caída resuelta"
        elif reason == "fallo de API":
            label = "fallo de API resuelto"
        else:
            label = "alerta resuelta"
    else:
        label = f"alerta · {reason}" if reason else "alerta disparada"
    return resource, label, badge


def get_latest_real_dns_change_ms(organization_id) -> int | None:
    """Return latest DNSChangeHistory timestamp (UTC ms) excluding pure intra-/24 or /48 rotations.

    Shared single source of truth used by BOTH the DNS module strip card and Cambios recientes.
    """
    for ch in (
        DNSChangeHistory.objects.filter(record__organization_id=organization_id)
        .select_related("record")
        .order_by("-changed_at")[:50]
    ):
        rec = ch.record
        if rec.record_type in ("A", "AAAA"):
            old_cidrs = DNSMonitorService._values_to_cidr_reference(ch.old_value)
            new_cidrs = DNSMonitorService._values_to_cidr_reference(ch.new_value)
            if old_cidrs and old_cidrs == new_cidrs:
                continue
        return _epoch_ms(ch.changed_at)
    return None


def _build_canonical_name_resolver(resources: list | None):
    """Map resource_id & host -> unified display name (preferring Uptime/API name per host)."""
    host_preferred: dict[str, str] = {}
    id_to_host: dict[str, str] = {}
    name_low_to_host: dict[str, str] = {}

    if not resources:
        return lambda rid, raw_name: raw_name

    # First pass: prefer uptime, then api, then domain/ssl/dns, then security
    priority = {"uptime": 0, "api": 1, "domain": 2, "ssl": 3, "dns": 4, "security": 5, "guardian": 6}
    ordered = sorted(resources, key=lambda r: priority.get(r.module, 9))
    for r in ordered:
        host = (getattr(r, "host", "") or "").strip().lower()
        if host:
            id_to_host[str(r.id)] = host
            name_low_to_host[r.name.strip().lower()] = host
            if host not in host_preferred:
                host_preferred[host] = r.name

    def _resolve(rid: str | None, raw_name: str) -> str:
        if rid and str(rid) in id_to_host:
            host = id_to_host[str(rid)]
            if host in host_preferred:
                return host_preferred[host]
        low = (raw_name or "").strip().lower()
        if low in name_low_to_host:
            host = name_low_to_host[low]
            if host in host_preferred:
                return host_preferred[host]
        return raw_name

    return _resolve


def build_recent_changes(
    organization_id,
    module_filter: str | None = None,
    range_key: str = "6h",
    limit: int = 6,
    now=None,
    resources: list | None = None,
    stopped_gaps: list[dict[str, int]] | None = None,
) -> list[dict[str, Any]]:
    """Aggregate real Spanish-formatted transitions, closures, maintenance, and monitoring resume."""
    now = now or timezone.now()
    total_seconds, _ = RANGE_CONFIG.get(range_key, RANGE_CONFIG["6h"])
    since = now - timedelta(seconds=total_seconds)
    canonical_name = _build_canonical_name_resolver(resources)
    events: list[dict[str, Any]] = []

    # 1. Normalized state transitions (Uptime, API, Guardian, Security Headers)
    tr_qs = ResourceStateTransition.objects.filter(
        organization_id=organization_id,
        transitioned_at__gte=since,
    ).order_by("-transitioned_at")
    if module_filter:
        tr_qs = tr_qs.filter(module=module_filter)
    for tr in tr_qs[: limit * 4]:
        if tr.from_state == "no_data" and tr.to_state == "healthy" and tr.module != "guardian":
            continue
        link_map = {
            "uptime": f"/monitoring?target={tr.resource_id}",
            "api": f"/api-checks?id={tr.resource_id}",
            "security": f"/security-headers?id={tr.resource_id}",
            "guardian": f"/senti9?id={tr.resource_id}",
        }
        events.append(
            {
                "id": f"tr:{tr.id}",
                "at": _epoch_ms(tr.transitioned_at),
                "module": tr.module,
                "resource_id": str(tr.resource_id),
                "resource": canonical_name(str(tr.resource_id), tr.resource_name),
                "from": tr.from_state,
                "to": tr.to_state,
                "label": _describe_transition(tr.module, tr.from_state, tr.to_state, tr.reason),
                "secondary": None,
                "badge": None,
                "detail": tr.reason or None,
                "link": link_map.get(tr.module, "/"),
            }
        )

    # 2. Monitoring resumed events from detected stopped gaps in the selected range
    if module_filter in (None, "", "uptime", "api") and stopped_gaps:
        now_ms = _epoch_ms(now)
        for gap in stopped_gaps:
            from_ts = gap.get("from_ts")
            to_ts = gap.get("to_ts")
            # Emit "reanudado" when gap ended before now (meaning monitoring resumed!)
            if from_ts and to_ts and to_ts < (now_ms - 60_000):
                dur_sec = max(60.0, (to_ts - from_ts) / 1000.0)
                events.append(
                    {
                        "id": f"sys-resume:{to_ts}",
                        "at": to_ts,
                        "module": "system",
                        "resource_id": "platform",
                        "resource": "Monitoreo",
                        "from": "no_data",
                        "to": "healthy",
                        "label": f"reanudado · estuvo detenido {_format_duration_es(dur_sec)}",
                        "secondary": None,
                        "badge": None,
                        "detail": "La plataforma reanudó la ejecución de comprobaciones tras un periodo detenido.",
                        "link": "/monitoring",
                    }
                )

    # 3. DNS value changes (excluding pure intra-/24 or /48 CDN rotations)
    if module_filter in (None, "", "dns"):
        for ch in (
            DNSChangeHistory.objects.filter(
                record__organization_id=organization_id,
                changed_at__gte=since,
            )
            .select_related("record")
            .order_by("-changed_at")[: limit * 3]
        ):
            rec = ch.record
            if rec.record_type in ("A", "AAAA"):
                old_cidrs = DNSMonitorService._values_to_cidr_reference(ch.old_value)
                new_cidrs = DNSMonitorService._values_to_cidr_reference(ch.new_value)
                if old_cidrs and old_cidrs == new_cidrs:
                    continue
            to_st = "degraded" if rec.matches_expected is False else "healthy"
            events.append(
                {
                    "id": f"dns:{ch.id}",
                    "at": _epoch_ms(ch.changed_at),
                    "module": "dns",
                    "resource_id": str(rec.id),
                    "resource": f"{rec.domain} ({rec.record_type})",
                    "from": "healthy",
                    "to": to_st,
                    "label": "valor DNS cambió",
                    "secondary": None,
                    "badge": None,
                    "detail": f"{ch.old_value} -> {ch.new_value}" if ch.old_value else ch.new_value,
                    "link": f"/dns?id={rec.id}",
                }
            )

    # 4. Domain WHOIS/RDAP registration changes
    if module_filter in (None, "", "domain"):
        field_labels = {
            "registrar": "registrador cambió",
            "name_servers": "nameservers cambiaron",
            "is_locked": "bloqueo de transferencia cambió",
            "status": "estados EPP cambiaron",
            "expiration_date": "fecha de vencimiento cambió",
        }
        for ch in (
            DomainChangeHistory.objects.filter(
                domain_info__organization_id=organization_id,
                changed_at__gte=since,
            )
            .select_related("domain_info")
            .order_by("-changed_at")[:limit]
        ):
            dom = ch.domain_info
            events.append(
                {
                    "id": f"dom:{ch.id}",
                    "at": _epoch_ms(ch.changed_at),
                    "module": "domain",
                    "resource_id": str(dom.id),
                    "resource": dom.domain,
                    "from": "healthy",
                    "to": "degraded",
                    "label": field_labels.get(ch.field_name, f"{ch.field_name} cambió"),
                    "secondary": None,
                    "badge": None,
                    "detail": None,
                    "link": f"/domains?id={dom.id}",
                }
            )

    # 5. SSL renewals from issuance_history
    if module_filter in (None, "", "ssl"):
        for cert in SSLCertificate.objects.filter(organization_id=organization_id).only(
            "id", "domain", "port", "issuance_history"
        ):
            hist = cert.issuance_history if isinstance(cert.issuance_history, list) else []
            if len(hist) <= 1:
                continue
            latest = hist[0] if isinstance(hist[0], dict) else None
            ts_str = (latest.get("detected_at") or latest.get("seen_at") or latest.get("issued_at")) if latest else None
            if ts_str:
                try:
                    dt_val = datetime.fromisoformat(str(ts_str).replace("Z", "+00:00"))
                    if dt_val.tzinfo is None:
                        dt_val = dt_val.replace(tzinfo=dt_timezone.utc)
                    if dt_val < since:
                        continue
                    events.append(
                        {
                            "id": f"ssl-renew:{cert.id}:{ts_str}",
                            "at": _epoch_ms(dt_val),
                            "module": "ssl",
                            "resource_id": str(cert.id),
                            "resource": cert.domain,
                            "from": "degraded",
                            "to": "healthy",
                            "label": "certificado renovado",
                            "secondary": None,
                            "badge": None,
                            "detail": None,
                            "link": f"/ssl?id={cert.id}",
                        }
                    )
                except ValueError:
                    pass

    # 6. Incidents (opened & closed/resolved in range — structured Spanish + open duration)
    if module_filter in (None, ""):
        for inc in Incident.objects.filter(
            organization_id=organization_id,
            opened_at__gte=since,
        ).order_by("-opened_at")[:limit]:
            res_name, reason_es, badge, raw_title = _humanize_incident(inc)
            display_res = canonical_name(str(inc.target_id) if inc.target_id else None, res_name)
            label = f"incidente abierto · {reason_es}" if reason_es else "incidente abierto"
            events.append(
                {
                    "id": f"inc-open:{inc.id}",
                    "at": _epoch_ms(inc.opened_at),
                    "module": "incidents",
                    "resource_id": str(inc.target_id or inc.id),
                    "resource": display_res,
                    "from": "healthy",
                    "to": "down" if inc.priority in ("critical", "high") else "degraded",
                    "label": label,
                    "secondary": None,
                    "badge": badge,
                    "detail": raw_title,
                    "link": f"/incidents?id={inc.id}",
                }
            )

        for inc in Incident.objects.filter(
            organization_id=organization_id,
            resolved_at__gte=since,
        ).order_by("-resolved_at")[:limit]:
            res_name, _reason_es, badge, raw_title = _humanize_incident(inc)
            display_res = canonical_name(str(inc.target_id) if inc.target_id else None, res_name)
            is_closed_only = inc.status == Incident.Status.CLOSED
            dur_str = ""
            if inc.opened_at and inc.resolved_at and inc.resolved_at > inc.opened_at:
                dur_str = f"abierto {_format_duration_es((inc.resolved_at - inc.opened_at).total_seconds())}"
            parts = [
                "incidente cerrado" if is_closed_only else "incidente resuelto",
                inc.resolution_summary.strip() if inc.resolution_summary else None,
                dur_str or None,
            ]
            events.append(
                {
                    "id": f"inc-res:{inc.id}",
                    "at": _epoch_ms(inc.resolved_at),
                    "module": "incidents",
                    "resource_id": str(inc.target_id or inc.id),
                    "resource": display_res,
                    "from": "down",
                    "to": "healthy",
                    "label": " · ".join(p for p in parts if p),
                    "secondary": None,
                    "badge": badge,
                    "detail": raw_title,
                    "link": f"/incidents?id={inc.id}",
                }
            )

        # 7. Maintenance windows started or finished in range
        maint_qs = MaintenanceWindow.objects.filter(
            organization_id=organization_id,
        ).exclude(status=MaintenanceWindow.Status.CANCELLED)
        for win in maint_qs.filter(start_time__gte=since, start_time__lte=now).order_by("-start_time")[:4]:
            events.append(
                {
                    "id": f"maint-start:{win.id}",
                    "at": _epoch_ms(win.start_time),
                    "module": "maintenance",
                    "resource_id": str(win.id),
                    "resource": win.title,
                    "from": "healthy",
                    "to": "maintenance",
                    "label": "mantenimiento iniciado",
                    "secondary": None,
                    "badge": None,
                    "detail": win.description or win.title,
                    "link": "/maintenance",
                }
            )
        for win in maint_qs.filter(end_time__gte=since, end_time__lte=now).order_by("-end_time")[:4]:
            events.append(
                {
                    "id": f"maint-end:{win.id}",
                    "at": _epoch_ms(win.end_time),
                    "module": "maintenance",
                    "resource_id": str(win.id),
                    "resource": win.title,
                    "from": "maintenance",
                    "to": "healthy",
                    "label": "mantenimiento finalizado",
                    "secondary": None,
                    "badge": None,
                    "detail": win.description or win.title,
                    "link": "/maintenance",
                }
            )

    # 8. Correlate alerts into existing transitions (one event per transition, alert as secondary note)
    target_type_map = {
        "monitoring": "uptime",
        "api_check": "api",
        "ssl": "ssl",
        "dns": "dns",
        "domain": "domain",
        "security_headers": "security",
        "agent_probe": "guardian",
    }
    alert_qs = Alert.objects.filter(
        organization_id=organization_id,
        created_at__gte=since,
    ).order_by("-created_at")[: limit * 3]

    for al in alert_qs:
        mod = target_type_map.get(al.target_type, "alerts")
        if module_filter and mod != module_filter:
            continue
        is_resolved = al.status == Alert.Status.RESOLVED
        al_ts = _epoch_ms(al.resolved_at or al.created_at) if is_resolved else _epoch_ms(al.created_at)
        al_rid = str(al.target_id or "")
        to_st = "healthy" if is_resolved else ("down" if al.severity == "critical" else "degraded")

        # Try to merge into an existing state transition for the same resource within +/- 10 minutes
        merged = False
        if al_rid:
            for ev in events:
                if (
                    ev["module"] == mod
                    and ev["resource_id"] == al_rid
                    and ev["to"] == to_st
                    and abs(ev["at"] - al_ts) <= 600_000
                ):
                    ev["secondary"] = "alerta resuelta" if is_resolved else "alerta disparada"
                    merged = True
                    break
        if merged:
            continue

        # Only add standalone alert if there is no transition for that resource/module in the same window
        if mod in ("ssl", "domain") or len(events) < limit:
            res_name, label, badge = _humanize_alert(al, is_resolved)
            display_res = canonical_name(al_rid or None, res_name)
            events.append(
                {
                    "id": f"alert:{al.id}",
                    "at": al_ts,
                    "module": mod,
                    "resource_id": al_rid or str(al.id),
                    "resource": display_res,
                    "from": "down" if is_resolved else "healthy",
                    "to": to_st,
                    "label": label,
                    "secondary": "alerta resuelta" if is_resolved else None,
                    "badge": badge,
                    "detail": al.title,
                    "link": f"/alerts?id={al.id}",
                }
            )

    events.sort(key=lambda e: e["at"], reverse=True)
    deduped: list[dict[str, Any]] = []
    last_key_by_resource: dict[tuple[str, str], tuple[str, str]] = {}
    for ev in events:
        res_key = (ev["module"], ev["resource_id"])
        sig = (ev["to"], ev["label"])
        if last_key_by_resource.get(res_key) == sig:
            continue
        last_key_by_resource[res_key] = sig
        deduped.append(ev)

    selected = deduped[:limit]
    # Never drop a platform "Monitoreo reanudado" event from the window summary when > limit transitions follow it
    if not any(e["module"] == "system" for e in selected):
        sys_ev = next((e for e in deduped[limit:] if e["module"] == "system"), None)
        if sys_ev is not None:
            selected = (selected[: max(0, limit - 1)] + [sys_ev])
            selected.sort(key=lambda e: e["at"], reverse=True)
    return selected


def build_upcoming_expirations(
    organization_id,
    ssl_warning_days: int = 14,
    domain_warning_days: int = 60,
    now=None,
) -> dict[str, Any]:
    """Build real list of upcoming SSL and Domain expirations (excluding domains without a date)."""
    now = now or timezone.now()
    all_items: list[dict[str, Any]] = []

    for cert in SSLCertificate.objects.filter(
        organization_id=organization_id,
        expiration_date__isnull=False,
    ).only("id", "domain", "port", "issuer", "expiration_date", "days_remaining"):
        days = (cert.expiration_date - now).days
        issuer_low = (cert.issuer or "").lower()
        auto_renew = True if ("let's encrypt" in issuer_low or "google trust" in issuer_low or "zerossl" in issuer_low) else None
        all_items.append(
            {
                "id": str(cert.id),
                "resource": f"{cert.domain}:{cert.port}" if cert.port and cert.port != 443 else cert.domain,
                "type": "certificate",
                "days": days,
                "expires_at": _epoch_ms(cert.expiration_date),
                "auto_renew": auto_renew,
                "warning_threshold_days": ssl_warning_days,
                "severity": "down" if days <= 0 else ("degraded" if days <= ssl_warning_days else "healthy"),
                "link": f"/ssl?id={cert.id}",
            }
        )

    for dom in DomainInfo.objects.filter(organization_id=organization_id).only(
        "id", "domain", "expiration_date", "manual_expiration_date", "auto_renew"
    ):
        if dom.expiration_date is not None:
            exp_dt = dom.expiration_date
            days = (exp_dt - now).days
        elif dom.manual_expiration_date is not None:
            exp_dt = datetime.combine(dom.manual_expiration_date, datetime.min.time(), tzinfo=dt_timezone.utc)
            days = (dom.manual_expiration_date - now.date()).days
        else:
            continue

        warn_at = 30 if dom.auto_renew is not True else domain_warning_days
        sev = "down" if days <= 0 else ("degraded" if (days <= domain_warning_days or (days <= 30 and dom.auto_renew is not True)) else "healthy")
        all_items.append(
            {
                "id": str(dom.id),
                "resource": dom.domain,
                "type": "domain",
                "days": days,
                "expires_at": _epoch_ms(exp_dt),
                "auto_renew": dom.auto_renew,
                "warning_threshold_days": warn_at,
                "severity": sev,
                "link": f"/domains?id={dom.id}",
            }
        )

    all_items.sort(key=lambda x: x["days"])
    within_90d = [item for item in all_items if item["days"] <= 90][:5]
    next_beyond_90d = next((item for item in all_items if item["days"] > 90), None)

    return {
        "items": within_90d,
        "next_beyond_90d": next_beyond_90d,
    }
