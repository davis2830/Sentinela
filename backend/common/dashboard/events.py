"""Real state change events ('Cambios recientes') and upcoming expirations ('Próximos vencimientos')."""

from __future__ import annotations

from datetime import datetime, timezone as dt_timezone
from typing import Any

from django.utils import timezone

from alerts.models import Alert
from common.models import ResourceStateTransition
from dns_monitor.models import DNSChangeHistory
from domain.models import DomainChangeHistory, DomainInfo
from incidents.models import Incident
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


def build_recent_changes(organization_id, module_filter: str | None = None, limit: int = 12) -> list[dict[str, Any]]:
    """Aggregate real transitions across ResourceStateTransition, DNS, Domains, SSL renewals, Alerts, and Incidents."""
    events: list[dict[str, Any]] = []

    # 1. Normalized state transitions (Uptime, API, Guardian, Security Headers)
    tr_qs = ResourceStateTransition.objects.filter(organization_id=organization_id).order_by("-transitioned_at")
    if module_filter:
        tr_qs = tr_qs.filter(module=module_filter)
    for tr in tr_qs[: limit * 2]:
        # Skip initial no_data -> healthy noise unless it's a recovery/failure/degradation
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
                "link": link_map.get(tr.module, "/"),
            }
        )

    # 2. DNS value changes
    if module_filter in (None, "", "dns"):
        for ch in (
            DNSChangeHistory.objects.filter(record__organization_id=organization_id)
            .select_related("record")
            .order_by("-changed_at")[:limit]
        ):
            rec = ch.record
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
            DomainChangeHistory.objects.filter(domain_info__organization_id=organization_id)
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
                    "link": f"/domains?id={dom.id}",
                }
            )

    # 4. SSL renewals from issuance_history (only when >1 issuance or recorded renewal timestamp)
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
                            "link": f"/ssl?id={cert.id}",
                        }
                    )
                except ValueError:
                    pass

    # 5. Incidents (opened & resolved)
    if module_filter in (None, ""):
        for inc in Incident.objects.filter(organization_id=organization_id).order_by("-opened_at")[:limit]:
            events.append(
                {
                    "id": f"inc-open:{inc.id}",
                    "at": _epoch_ms(inc.opened_at),
                    "module": "incidents",
                    "resource_id": str(inc.id),
                    "resource": inc.title,
                    "from": "healthy",
                    "to": "down" if inc.priority in ("critical", "high") else "degraded",
                    "label": "incidente abierto",
                    "link": f"/incidents?id={inc.id}",
                }
            )
            if inc.resolved_at:
                events.append(
                    {
                        "id": f"inc-res:{inc.id}",
                        "at": _epoch_ms(inc.resolved_at),
                        "module": "incidents",
                        "resource_id": str(inc.id),
                        "resource": inc.title,
                        "from": "down",
                        "to": "healthy",
                        "label": "incidente resuelto",
                        "link": f"/incidents?id={inc.id}",
                    }
                )

    # 6. Alerts if no transitions exist yet (or for SSL/Domain alerts)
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
        for al in Alert.objects.filter(organization_id=organization_id).order_by("-created_at")[:limit]:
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
                    "link": f"/alerts?id={al.id}",
                }
            )

    events.sort(key=lambda e: e["at"], reverse=True)
    # Collapse consecutive identical (module, resource_id, label) entries (e.g. rotating DNS A records)
    # while preserving real alternating transitions (down -> recovered -> down).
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
