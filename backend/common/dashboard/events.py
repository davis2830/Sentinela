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


def _humanize_incident(inc: Incident) -> tuple[str, str, str | None, str]:
    """Convert raw English/system incident titles into clean Spanish fields.

    Returns (resource_name, reason_phrase, badge, full_detail_tooltip).
    """
    raw = (inc.title or "").strip()
    cleaned = re.sub(r"^Incidente:\s*", "", raw, flags=re.IGNORECASE).strip()
    badge: str | None = None
    if re.search(r"\[FLAPPING\]", cleaned, flags=re.IGNORECASE):
        badge = "Inestable"
        cleaned = re.sub(r"\[FLAPPING\]\s*", "", cleaned, flags=re.IGNORECASE).strip()

    resource = (inc.impacted_service or "").strip()
    reason = ""

    patterns = [
        (r"^Target is down:\s*(.+)$", "sin respuesta"),
        (r"^API check failed:\s*(.+)$", "fallo de API"),
        (r"^Slow response time:\s*(.+)$", "respuesta lenta"),
        (r"^High latency:\s*(.+)$", "latencia alta"),
        (r"^SSL certificate expiring:\s*(.+)$", "certificado por vencer"),
        (r"^SSL certificate expired:\s*(.+)$", "certificado vencido"),
        (r"^Domain expiring:\s*(.+)$", "dominio por vencer"),
        (r"^DNS record changed:\s*(.+)$", "cambio DNS"),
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
        # Handle "Nombre · motivo" format from manual incidents
        if " · " in cleaned:
            parts = cleaned.split(" · ", 1)
            resource = parts[0].strip()
            reason = parts[1].strip()
        else:
            resource = cleaned or "Recurso"

    return resource, reason, badge, raw


def build_recent_changes(
    organization_id,
    module_filter: str | None = None,
    range_key: str = "6h",
    limit: int = 12,
    now=None,
) -> list[dict[str, Any]]:
    """Aggregate real Spanish-formatted transitions, closures, and maintenance events within range_key."""
    now = now or timezone.now()
    total_seconds, _ = RANGE_CONFIG.get(range_key, RANGE_CONFIG["6h"])
    since = now - timedelta(seconds=total_seconds)
    events: list[dict[str, Any]] = []

    # 1. Normalized state transitions (Uptime, API, Guardian, Security Headers)
    tr_qs = ResourceStateTransition.objects.filter(
        organization_id=organization_id,
        transitioned_at__gte=since,
    ).order_by("-transitioned_at")
    if module_filter:
        tr_qs = tr_qs.filter(module=module_filter)
    for tr in tr_qs[: limit * 3]:
        if tr.from_state == "no_data" and tr.to_state == "healthy" and tr.module != "guardian":
            continue
        link_map = {
            "uptime": f"/monitoring?target={tr.resource_id}",
            "api": f"/api-checks?id={tr.resource_id}",
            "security": f"/security-headers?id={tr.resource_id}",
            "guardian": f"/monitoring/senti9?id={tr.resource_id}",
        }
        events.append(
            {
                "id": f"tr:{tr.id}",
                "at": _epoch_ms(tr.transitioned_at),
                "module": tr.module,
                "resource_id": str(tr.resource_id),
                "resource": tr.resource_name,
                "from": tr.from_state,
                "to": tr.to_state,
                "label": _describe_transition(tr.module, tr.from_state, tr.to_state, tr.reason),
                "badge": None,
                "detail": tr.reason or None,
                "link": link_map.get(tr.module, "/"),
            }
        )

    # 2. DNS value changes (ignore pure intra-/24 or /48 CDN IP rotations)
    if module_filter in (None, "", "dns"):
        for ch in (
            DNSChangeHistory.objects.filter(
                record__organization_id=organization_id,
                changed_at__gte=since,
            )
            .select_related("record")
            .order_by("-changed_at")[: limit * 2]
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
                    "badge": None,
                    "detail": f"{ch.old_value} -> {ch.new_value}" if ch.old_value else ch.new_value,
                    "link": f"/dns?id={rec.id}",
                }
            )

    # 3. Domain WHOIS/RDAP registration changes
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
                    "badge": None,
                    "detail": None,
                    "link": f"/domains?id={dom.id}",
                }
            )

    # 4. SSL renewals from issuance_history
    if module_filter in (None, "", "ssl"):
        for cert in SSLCertificate.objects.filter(organization_id=organization_id).only(
            "id", "domain", "port", "issuance_history"
        ):
            hist = cert.issuance_history if isinstance(cert.issuance_history, list) else []
            if len(hist) <= 1:
                continue
            latest = hist[0] if isinstance(hist[0], dict) else None
            ts_str = latest.get("seen_at") or latest.get("issued_at") if latest else None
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
                            "badge": None,
                            "detail": None,
                            "link": f"/ssl?id={cert.id}",
                        }
                    )
                except ValueError:
                    pass

    # 5. Incidents (opened, resolved, and closed in range — structured Spanish)
    if module_filter in (None, ""):
        opened_incs = Incident.objects.filter(
            organization_id=organization_id,
            opened_at__gte=since,
        ).order_by("-opened_at")[:limit]
        for inc in opened_incs:
            res_name, reason_es, badge, raw_title = _humanize_incident(inc)
            label = f"incidente abierto · {reason_es}" if reason_es else "incidente abierto"
            events.append(
                {
                    "id": f"inc-open:{inc.id}",
                    "at": _epoch_ms(inc.opened_at),
                    "module": "incidents",
                    "resource_id": str(inc.id),
                    "resource": res_name,
                    "from": "healthy",
                    "to": "down" if inc.priority in ("critical", "high") else "degraded",
                    "label": label,
                    "badge": badge,
                    "detail": raw_title,
                    "link": f"/incidents?id={inc.id}",
                }
            )

        closed_incs = Incident.objects.filter(
            organization_id=organization_id,
        ).filter(resolved_at__gte=since).order_by("-resolved_at")[:limit]
        for inc in closed_incs:
            res_name, _reason_es, badge, raw_title = _humanize_incident(inc)
            is_closed_only = inc.status == Incident.Status.CLOSED
            suffix = f" · {inc.resolution_summary}" if inc.resolution_summary else ""
            events.append(
                {
                    "id": f"inc-res:{inc.id}",
                    "at": _epoch_ms(inc.resolved_at),
                    "module": "incidents",
                    "resource_id": str(inc.id),
                    "resource": res_name,
                    "from": "down",
                    "to": "healthy",
                    "label": ("incidente cerrado" if is_closed_only else "incidente resuelto") + suffix[:50],
                    "badge": badge,
                    "detail": raw_title,
                    "link": f"/incidents?id={inc.id}",
                }
            )

        # 6. Maintenance windows started or finished in range
        maint_qs = MaintenanceWindow.objects.filter(
            organization_id=organization_id,
        ).exclude(status=MaintenanceWindow.Status.CANCELLED)
        for win in maint_qs.filter(start_time__gte=since, start_time__lte=now).order_by("-start_time")[:6]:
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
                    "badge": None,
                    "detail": win.description or win.title,
                    "link": "/maintenance",
                }
            )
        for win in maint_qs.filter(end_time__gte=since, end_time__lte=now).order_by("-end_time")[:6]:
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
                    "badge": None,
                    "detail": win.description or win.title,
                    "link": "/maintenance",
                }
            )

    # 7. Alerts fallback for SSL/Domain within range
    if len(events) < limit and module_filter in (None, "", "ssl", "domain"):
        target_type_map = {
            "monitoring": "uptime",
            "api_check": "api",
            "ssl": "ssl",
            "dns": "dns",
            "domain": "domain",
            "security_headers": "security",
            "agent_probe": "guardian",
        }
        for al in Alert.objects.filter(
            organization_id=organization_id,
            created_at__gte=since,
        ).order_by("-created_at")[:limit]:
            mod = target_type_map.get(al.target_type, "alerts")
            if module_filter and mod != module_filter:
                continue
            to_st = (
                "healthy"
                if al.status == Alert.Status.RESOLVED
                else ("down" if al.severity == "critical" else "degraded")
            )
            events.append(
                {
                    "id": f"alert:{al.id}",
                    "at": _epoch_ms(al.created_at),
                    "module": mod,
                    "resource_id": str(al.target_id or al.id),
                    "resource": al.title,
                    "from": "healthy" if to_st != "healthy" else "down",
                    "to": to_st,
                    "label": "alerta resuelta" if al.status == Alert.Status.RESOLVED else "alerta disparada",
                    "badge": None,
                    "detail": al.title,
                    "link": f"/alerts?id={al.id}",
                }
            )

    events.sort(key=lambda e: e["at"], reverse=True)
    deduped: list[dict[str, Any]] = []
    last_label_by_resource: dict[tuple[str, str], str] = {}
    for ev in events:
        res_key = (ev["module"], ev["resource_id"])
        if last_label_by_resource.get(res_key) == ev["label"]:
            continue
        last_label_by_resource[res_key] = ev["label"]
        deduped.append(ev)
        if len(deduped) >= limit:
            break
    return deduped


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
            # Closed decision: domains without date do NOT appear here (they are in "Necesita atención")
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
