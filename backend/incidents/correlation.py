"""Deterministic cross-layer root-cause correlation for incidents (#1)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from urllib.parse import urlsplit

from django.db.models import Q
from django.utils import timezone


_SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}


def _minutes_between(older, newer) -> int:
    if not older or not newer:
        return 0
    return max(0, int((newer - older).total_seconds() // 60))


def _extract_host(endpoint: str) -> str:
    raw = (endpoint or "").strip()
    if not raw:
        return ""
    if "://" in raw:
        return (urlsplit(raw).hostname or "").strip().lower()
    return raw.split("/")[0].split(":")[0].strip().lower()


def _format_minutes_ago(minutes: int) -> str:
    if minutes <= 0:
        return "instantes antes del incidente"
    if minutes < 60:
        return f"{minutes} min antes del incidente"
    hours = minutes // 60
    rem = minutes % 60
    return f"{hours} h {rem} min antes" if rem else f"{hours} h antes"


def analyze_probable_cause(incident, *, window_minutes: int = 60, now=None) -> dict[str, Any]:
    """Cross-correlate real persisted signals across Sentinela layers for an incident.

    Never fabricates causes when there is no recorded evidence in the database.
    """
    ref_time = incident.opened_at or now or timezone.now()
    analyzed_at = now or timezone.now()
    org_id = incident.organization_id
    target_type = (incident.target_type or "").strip()
    target_id = incident.target_id

    if not target_type or not target_id:
        return {
            "summary": "",
            "confidence": "none",
            "analyzed_at": analyzed_at.isoformat(),
            "signals": [],
        }

    signals: list[dict[str, Any]] = []

    def add_signal(
        *,
        layer: str,
        severity: str,
        title: str,
        detail: str,
        occurred_at=None,
        resource_id=None,
        href: str | None = None,
    ) -> None:
        signals.append(
            {
                "layer": layer,
                "severity": severity,
                "title": title,
                "detail": detail,
                "occurred_at": occurred_at.isoformat() if occurred_at else None,
                "resource_id": str(resource_id) if resource_id else None,
                "href": href,
                "_delta": abs((ref_time - occurred_at).total_seconds()) if occurred_at else 10**9,
            }
        )

    # 1. Recent Deployment Markers (within window_minutes before incident, or up to 5 min after)
    from monitoring.models import DeploymentMarker, MonitoringCheck, MonitoringTarget, TargetCoverage

    dep_since = ref_time - timedelta(minutes=max(15, int(window_minutes)))
    dep_until = ref_time + timedelta(minutes=5)
    dep_qs = (
        DeploymentMarker.objects.filter(
            organization_id=org_id,
            deployed_at__gte=dep_since,
            deployed_at__lte=dep_until,
        )
        .filter(Q(target_type=target_type, target_id=target_id) | Q(target_id__isnull=True))
        .order_by("-deployed_at")[:5]
    )
    for dep in dep_qs:
        mins = _minutes_between(dep.deployed_at, ref_time)
        is_target_specific = dep.target_id is not None
        sev = "high" if (is_target_specific and mins <= 30) or mins <= 15 else "medium"
        commit_seg = f" ({dep.commit_sha[:7]})" if dep.commit_sha else ""
        detail_bits = [f"Entorno: {dep.environment}", _format_minutes_ago(mins)]
        if dep.author:
            detail_bits.append(f"Autor: {dep.author}")
        if dep.summary:
            detail_bits.append(dep.summary[:160])
        add_signal(
            layer="deployment",
            severity=sev,
            title=f"Despliegue reciente {dep.version}{commit_seg}",
            detail=" · ".join(detail_bits),
            occurred_at=dep.deployed_at,
            resource_id=dep.id,
            href=dep.url or (f"/monitoring/{target_id}" if target_type == "monitoring" else None),
        )

    # 2. Target-specific cross-layer coverage correlation (MonitoringTarget)
    if target_type in ("monitoring", "uptime"):
        target = (
            MonitoringTarget.objects.filter(id=target_id, organization_id=org_id)
            .select_related("agent_probe")
            .first()
        )
        if target is not None:
            coverage = (
                TargetCoverage.objects.filter(target=target)
                .select_related("ssl", "domain", "security")
                .prefetch_related("dns")
                .first()
            )

            # 2a. Senti9 agent probe offline OR cloud-vs-agent discrepancy
            if target.runner_type == "agent" and target.agent_probe is not None:
                probe = target.agent_probe
                probe_offline = probe.status == "offline" or (
                    probe.last_heartbeat is not None
                    and (ref_time - probe.last_heartbeat) > timedelta(minutes=3)
                )
                if probe_offline:
                    add_signal(
                        layer="senti9",
                        severity="high",
                        title=f"Guardián Senti9 '{probe.name}' sin conexión",
                        detail="El agente privado que ejecuta las pruebas no reporta heartbeat reciente; la caída puede ser de conectividad del nodo Senti9.",
                        occurred_at=probe.last_heartbeat,
                        resource_id=probe.id,
                        href=f"/senti9?id={probe.id}",
                    )

            host = _extract_host(target.endpoint)
            if host and target.target_type in ("http", "https", "tcp"):
                other_runner = "agent" if target.runner_type == "cloud" else "cloud"
                siblings = MonitoringTarget.objects.filter(
                    organization_id=org_id,
                    enabled=True,
                    runner_type=other_runner,
                    last_status="up",
                ).exclude(id=target.id)
                for sib in siblings[:25]:
                    if _extract_host(sib.endpoint) == host:
                        if target.runner_type == "cloud":
                            title = "Servicio operativo desde red interna (Senti9) pero caído desde nube"
                            detail = f"El monitor interno '{sib.name}' responde correctamente; probable fallo de DNS público, firewall, WAF o enlace externo."
                        else:
                            title = "Servicio operativo desde nube pero inaccesible desde Senti9"
                            detail = f"El monitor externo '{sib.name}' responde correctamente; probable problema en red local, DNS interno o VPN del guardián."
                        add_signal(
                            layer="senti9",
                            severity="high",
                            title=title,
                            detail=detail,
                            occurred_at=sib.last_checked_at,
                            resource_id=sib.id,
                            href=f"/monitoring/{sib.id}",
                        )
                        break

            # 2b. Linked SSL certificate issues
            if coverage and coverage.ssl:
                cert = coverage.ssl
                if not cert.is_valid or cert.error_message or (cert.days_remaining is not None and cert.days_remaining <= 0):
                    reason = (
                        cert.error_message
                        if cert.error_message
                        else (
                            f"Certificado vencido hace {abs(cert.days_remaining)} días"
                            if cert.days_remaining is not None and cert.days_remaining <= 0
                            else "Certificado TLS inválido o no confiable"
                        )
                    )
                    add_signal(
                        layer="ssl",
                        severity="high",
                        title=f"Fallo TLS/SSL en {cert.domain}",
                        detail=reason,
                        occurred_at=cert.last_scanned_at,
                        resource_id=cert.id,
                        href=f"/ssl?id={cert.id}",
                    )

            # 2c. Linked DNS changes / reference drift (120 min window)
            if coverage:
                from dns_monitor.models import DNSChangeHistory
                from dns_monitor.services import DNSMonitorService

                dns_records = list(coverage.dns.all())
                if dns_records:
                    dns_ids = [r.id for r in dns_records]
                    dns_since = ref_time - timedelta(minutes=max(120, int(window_minutes)))
                    recent_changes = (
                        DNSChangeHistory.objects.filter(
                            record_id__in=dns_ids,
                            changed_at__gte=dns_since,
                            changed_at__lte=ref_time + timedelta(minutes=5),
                        )
                        .select_related("record")
                        .order_by("-changed_at")[:5]
                    )
                    flagged_dns_ids = set()
                    for ch in recent_changes:
                        rec = ch.record
                        if rec.record_type in ("A", "AAAA"):
                            if DNSMonitorService._values_to_cidr_reference(
                                ch.old_value
                            ) == DNSMonitorService._values_to_cidr_reference(ch.new_value):
                                continue
                        mins = _minutes_between(ch.changed_at, ref_time)
                        add_signal(
                            layer="dns",
                            severity="high",
                            title=f"Cambio DNS ({rec.record_type}) en {rec.domain}",
                            detail=f"{ch.old_value or '—'} -> {ch.new_value or '—'} ({_format_minutes_ago(mins)})",
                            occurred_at=ch.changed_at,
                            resource_id=rec.id,
                            href=f"/dns?id={rec.id}",
                        )
                        flagged_dns_ids.add(rec.id)

                    for rec in dns_records:
                        if rec.id not in flagged_dns_ids and rec.matches_expected is False:
                            add_signal(
                                layer="dns",
                                severity="high",
                                title=f"Registro DNS ({rec.record_type}) fuera de referencia en {rec.domain}",
                                detail=f"Valor actual '{rec.value[:100]}' no coincide con la referencia esperada.",
                                occurred_at=rec.last_scanned_at,
                                resource_id=rec.id,
                                href=f"/dns?id={rec.id}",
                            )

            # 2d. Linked Domain changes or expiration (24h window)
            if coverage and coverage.domain:
                from domain.models import DomainChangeHistory

                dom = coverage.domain
                if dom.days_until_expiration is not None and dom.days_until_expiration <= 0:
                    add_signal(
                        layer="domain",
                        severity="high",
                        title=f"Dominio vencido: {dom.domain}",
                        detail=f"El dominio expiró hace {abs(dom.days_until_expiration)} días.",
                        occurred_at=dom.last_scanned_at,
                        resource_id=dom.id,
                        href=f"/domains?id={dom.id}",
                    )
                dom_changes = (
                    DomainChangeHistory.objects.filter(
                        domain_info=dom,
                        changed_at__gte=ref_time - timedelta(hours=24),
                        changed_at__lte=ref_time + timedelta(minutes=5),
                    )
                    .order_by("-changed_at")[:3]
                )
                for ch in dom_changes:
                    if ch.field_name in ("name_servers", "registrar", "status", "is_locked"):
                        add_signal(
                            layer="domain",
                            severity="high" if ch.field_name in ("name_servers", "status") else "medium",
                            title=f"Cambio reciente en dominio {dom.domain} ({ch.get_field_name_display()})",
                            detail=f"{ch.old_value[:80] or '—'} -> {ch.new_value[:80] or '—'}",
                            occurred_at=ch.changed_at,
                            resource_id=dom.id,
                            href=f"/domains?id={dom.id}",
                        )

            # 2e. Latest failed MonitoringCheck technical evidence within correlation window
            check_since = ref_time - timedelta(minutes=max(60, int(window_minutes)))
            last_bad = (
                MonitoringCheck.objects.filter(
                    target=target,
                    status__in=("down", "error", "slow"),
                    checked_at__gte=check_since,
                    checked_at__lte=ref_time + timedelta(minutes=5),
                )
                .order_by("-checked_at")
                .first()
            )
            if last_bad:
                details = last_bad.details or {}
                source = str(details.get("source") or "")
                err = str(details.get("error") or details.get("reason") or "")
                code = details.get("status_code")
                if source == "heartbeat_timeout":
                    overdue = details.get("overdue_seconds")
                    add_signal(
                        layer="uptime",
                        severity="medium",
                        title="Pulso Heartbeat no recibido dentro de la ventana",
                        detail=f"Retraso registrado: {overdue} s." if overdue is not None else "Proceso programado no envió señal a tiempo.",
                        occurred_at=last_bad.checked_at,
                        resource_id=target.id,
                        href=f"/monitoring/{target.id}",
                    )
                elif details.get("keyword_matched") is False:
                    kw = details.get("keyword_text") or ""
                    cond = details.get("keyword_condition") or "contains"
                    add_signal(
                        layer="uptime",
                        severity="medium",
                        title="Verificación de contenido HTTP fallida",
                        detail=f"Regla '{cond}' sobre '{kw}' no se cumplió en la respuesta.",
                        occurred_at=last_bad.checked_at,
                        resource_id=target.id,
                        href=f"/monitoring/{target.id}",
                    )
                elif err or (isinstance(code, int) and code >= 500):
                    msg = f"HTTP {code}" if isinstance(code, int) and code >= 500 else err[:160]
                    add_signal(
                        layer="uptime",
                        severity="low",
                        title=f"Último error observado en comprobación ({last_bad.status})",
                        detail=msg,
                        occurred_at=last_bad.checked_at,
                        resource_id=target.id,
                        href=f"/monitoring/{target.id}",
                    )

    elif target_type in ("api_check", "api"):
        from api_checks.models import APICheckResult

        api_since = ref_time - timedelta(minutes=max(60, int(window_minutes)))
        last_bad_api = (
            APICheckResult.objects.filter(
                target_id=target_id,
                status__in=("fail", "error", "rate_limited"),
                checked_at__gte=api_since,
                checked_at__lte=ref_time + timedelta(minutes=5),
            )
            .order_by("-checked_at")
            .first()
        )
        if last_bad_api:
            incident_text = f"{incident.title or ''} {incident.description or ''}".lower()
            is_rate_limit_incident = any(
                token in incident_text
                for token in ("429", "límite de velocidad", "limite de velocidad", "rate limit", "too many requests")
            )
            detail_lower = (last_bad_api.error_message or "").lower()
            contradicts_rate_limit = (
                is_rate_limit_incident
                and last_bad_api.status != "rate_limited"
                and (
                    last_bad_api.http_status != 429
                    or "no se pudo conectar" in detail_lower
                    or "connection" in detail_lower
                )
            )
            if not contradicts_rate_limit:
                if last_bad_api.status == "rate_limited" or last_bad_api.http_status == 429:
                    code = last_bad_api.http_status or 429
                    detail = last_bad_api.error_message or f"HTTP {code} · Límite de velocidad alcanzado"
                    title = "Límite de velocidad alcanzado en endpoint API"
                else:
                    detail = last_bad_api.error_message or (
                        f"HTTP {last_bad_api.http_status}"
                        if last_bad_api.http_status
                        else "Fallo de validación de contrato"
                    )
                    title = "Último fallo registrado en endpoint API"
                add_signal(
                    layer="api_check",
                    severity="low",
                    title=title,
                    detail=str(detail)[:180],
                    occurred_at=last_bad_api.checked_at,
                    resource_id=target_id,
                    href=f"/api-checks?id={target_id}",
                )

    # Sort signals by severity then closest timestamp to incident opened_at
    signals.sort(key=lambda s: (_SEVERITY_ORDER.get(s["severity"], 9), s["_delta"]))
    cleaned_signals = [{k: v for k, v in s.items() if k != "_delta"} for s in signals[:8]]

    if not cleaned_signals:
        return {
            "summary": "",
            "confidence": "none",
            "analyzed_at": analyzed_at.isoformat(),
            "signals": [],
        }

    top = cleaned_signals[0]
    high_count = sum(1 for s in cleaned_signals if s["severity"] == "high")
    if high_count >= 1:
        confidence = "high"
    elif any(s["severity"] == "medium" for s in cleaned_signals):
        confidence = "medium"
    else:
        confidence = "low"

    extra = f" (+{len(cleaned_signals) - 1} señal{'es' if len(cleaned_signals) > 2 else ''})" if len(cleaned_signals) > 1 else ""
    summary = f"{top['title']}{extra}"

    return {
        "summary": summary,
        "confidence": confidence,
        "analyzed_at": analyzed_at.isoformat(),
        "signals": cleaned_signals,
    }
