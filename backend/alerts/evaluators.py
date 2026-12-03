"""Condition evaluators and allowlisted dispatch; scheduling stays in services."""

from dataclasses import dataclass
from datetime import timedelta
from typing import Callable

from django.utils import timezone

from .models import AlertRule
from .services import AlertService


@dataclass(frozen=True)
class EvaluationResult:
    condition: str
    triggered: bool


class MetricEvaluators:
    @staticmethod
    def _check_ssl_expiring(rule, threshold):
        """Check if any SSL certificates are expiring within threshold days."""
        from ssl_monitor.models import SSLCertificate

        certs = SSLCertificate.objects.filter(organization_id=rule.organization_id, is_valid=True)
        if rule.target_id:
            certs = certs.filter(id=rule.target_id)

        now = timezone.now()
        threshold_date = now + timedelta(days=int(threshold))
        triggered = False

        for cert in certs:
            if cert.expiration_date and cert.expiration_date <= threshold_date:
                days_left = (cert.expiration_date - now).days
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Certificado SSL por vencer: {cert.domain}",
                    message=f"El certificado para {cert.domain} vence en {days_left} días.",
                    severity=rule.severity,
                    target_type="ssl",
                    target_id=cert.id,
                    metadata={"days_left": days_left, "domain": cert.domain},
                )
                triggered = True
            elif cert.expiration_date and cert.expiration_date > threshold_date:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=cert.id,
                )
        return triggered

    @staticmethod
    def _check_ssl_grade(rule, threshold):
        """Check if SSL certificate grade has dropped below A."""
        from ssl_monitor.models import SSLCertificate

        certs = SSLCertificate.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            certs = certs.filter(id=rule.target_id)

        grade_order = {"A+": 5, "A": 4, "B": 3, "C": 2, "D": 1, "F": 0}
        triggered = False

        for cert in certs:
            if not cert.is_valid or cert.error_message:
                continue
            grade = (cert.security_grade or "").strip().upper()
            val = grade_order.get(grade, 0)
            if grade and val < 4:  # Below A
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Baja calificación TLS: {cert.domain}",
                    message=f"El certificado para {cert.domain} tiene calificación criptográfica '{grade}' (esperada A o A+).",
                    severity=rule.severity,
                    target_type="ssl",
                    target_id=cert.id,
                    metadata={"grade": grade, "domain": cert.domain},
                )
                triggered = True
            elif val >= 4:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=cert.id,
                )
        return triggered

    @staticmethod
    def _check_ssl_invalid(rule):
        """Check if SSL certificate is invalid, untrusted, or has handshake error."""
        from ssl_monitor.models import SSLCertificate

        certs = SSLCertificate.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            certs = certs.filter(id=rule.target_id)

        triggered = False
        for cert in certs:
            if not cert.is_valid or cert.error_message:
                err = cert.error_message or "Certificado no válido o expirado"
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Certificado SSL inválido: {cert.domain}",
                    message=f"Fallo en la negociación TLS para {cert.domain}: {err}.",
                    severity=rule.severity,
                    target_type="ssl",
                    target_id=cert.id,
                    metadata={"error": err, "domain": cert.domain},
                )
                triggered = True
            else:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=cert.id,
                )
        return triggered

    @staticmethod
    def _is_target_in_maintenance(target):
        """Check if target is currently within an active maintenance window that suppresses alerts."""
        now_time = timezone.now()
        try:
            from maintenance.services import MaintenanceWindowService

            if MaintenanceWindowService.is_target_in_maintenance(
                organization_id=target.organization_id,
                target_type="monitoring",
                target_id=target.id,
                at_time=now_time,
                require_suppress_notifications=True,
            ):
                return True
        except Exception:
            pass

        try:
            from monitoring.models import MaintenanceWindow

            if MaintenanceWindow.objects.filter(
                target=target,
                start_time__lte=now_time,
                end_time__gte=now_time,
                active=True,
            ).exists():
                return True
        except Exception:
            pass

        return False

    @staticmethod
    def _check_status_down(rule):
        """Check if any monitoring targets are currently down. Auto-resolves if recovered or in maintenance."""
        from monitoring.models import MonitoringTarget

        all_targets = MonitoringTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            all_targets = all_targets.filter(id=rule.target_id)

        triggered = False

        for target in all_targets:
            if MetricEvaluators._is_target_in_maintenance(target):
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
                continue

            if target.last_status in ("down", "error"):
                required = max(1, int(getattr(target, "alert_after_failures", 2) or 1))
                recent = list(target.checks.order_by("-checked_at").values_list("status", flat=True)[:required])
                if recent and (len(recent) < required or not all(s in ("down", "error") for s in recent)):
                    continue

                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Recurso caído: {target.name}",
                    message=f"El monitor {target.name} ({target.endpoint}) no responde tras {len(recent) or 1} fallos consecutivos.",
                    severity=rule.severity,
                    target_type="monitoring",
                    target_id=target.id,
                    metadata={
                        "target_name": target.name,
                        "endpoint": target.endpoint,
                        "consecutive_failures": len(recent) or 1,
                    },
                )
                triggered = True
            elif target.last_status == "up":
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )

        return triggered

    @staticmethod
    def _check_response_time(rule, threshold):
        """Check if any monitoring targets have response time above threshold. Auto-resolves if normal or in maintenance."""
        from monitoring.models import MonitoringTarget

        targets = MonitoringTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False

        for target in targets:
            if MetricEvaluators._is_target_in_maintenance(target):
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
                continue

            if target.last_latency and target.last_latency > threshold:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Respuesta lenta: {target.name}",
                    message=f"El monitor {target.name} respondió en {target.last_latency:.0f} ms (umbral: {threshold} ms).",
                    severity=rule.severity,
                    target_type="monitoring",
                    target_id=target.id,
                    metadata={"latency_ms": target.last_latency, "threshold_ms": threshold},
                )
                triggered = True
            elif target.last_latency and target.last_latency <= threshold:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )

        return triggered

    @staticmethod
    def _check_uptime_below(rule, threshold):
        """Check if any monitoring targets have uptime SLA below threshold."""
        from monitoring.models import MonitoringTarget

        targets = MonitoringTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        since = timezone.now() - timedelta(hours=24)
        triggered = False

        for target in targets:
            if MetricEvaluators._is_target_in_maintenance(target):
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
                continue

            results = target.checks.filter(checked_at__gte=since)
            tot = results.count()
            if tot > 0:
                up_cnt = results.filter(status="up").count()
                sla = (up_cnt / tot) * 100
                if sla < threshold:
                    AlertService.create_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        title=f"Bajo Uptime SLA: {target.name}",
                        message=f"El objetivo {target.name} tiene un SLA de {sla:.1f}% en las últimas 24h (umbral: {threshold}%).",
                        severity=rule.severity,
                        target_type="monitoring",
                        target_id=target.id,
                        metadata={"sla": sla, "threshold": threshold},
                    )
                    triggered = True
        return triggered

    @staticmethod
    def _check_dns_changed(rule):
        """Check if DNS records drifted from their expected reference (or changed when no reference is set)."""
        from dns_monitor.models import DNSRecord

        now = timezone.now()
        recent = now - timedelta(hours=24)

        records = DNSRecord.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            records = records.filter(id=rule.target_id)

        triggered = False
        for record in records:
            ttl_seconds = max(int(record.ttl or 300), 60)
            within_ttl_window = bool(
                record.last_change_at and (now - record.last_change_at).total_seconds() < ttl_seconds
            )
            is_rotating = (record.propagation_status or "").lower() == "rotating"
            is_propagating = record.propagation_status == "propagating" or within_ttl_window or is_rotating

            has_expected = bool(record.expected_values)
            if has_expected:
                if record.matches_expected is False and not is_propagating:
                    AlertService.create_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        title=f"DNS fuera de referencia: {record.domain} {record.record_type}",
                        message=f"El registro {record.record_type} de {record.domain} no coincide con la referencia esperada.",
                        severity=rule.severity,
                        target_type="dns",
                        target_id=record.id,
                        metadata={"domain": record.domain, "record_type": record.record_type},
                    )
                    triggered = True
                elif record.matches_expected is True or is_rotating:
                    AlertService.auto_resolve_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        target_id=record.id,
                    )
            elif record.last_change_at and record.last_change_at >= recent and not is_propagating:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Cambio en registro DNS: {record.domain} {record.record_type}",
                    message=f"El registro DNS {record.record_type} de {record.domain} cambió de valor.",
                    severity=rule.severity,
                    target_type="dns",
                    target_id=record.id,
                    metadata={"domain": record.domain, "record_type": record.record_type},
                )
                triggered = True
        return triggered

    @staticmethod
    def _check_dns_critical_record_changed(rule):
        """Alert when critical DNS posture records (MX, TXT, NS, CAA, SOA) change or drift."""
        from dns_monitor.models import DNSRecord

        now = timezone.now()
        recent = now - timedelta(hours=24)
        critical_types = ("MX", "TXT", "NS", "CAA", "SOA")

        records = DNSRecord.objects.filter(
            organization_id=rule.organization_id,
            record_type__in=critical_types,
        )
        if rule.target_id:
            records = records.filter(id=rule.target_id)

        triggered = False
        for record in records:
            ttl_seconds = max(int(record.ttl or 300), 60)
            within_ttl = bool(
                record.last_change_at and (now - record.last_change_at).total_seconds() < ttl_seconds
            )
            is_propagating = record.propagation_status in ("propagating", "rotating") or within_ttl

            has_expected = bool(record.expected_values)
            if has_expected:
                if record.matches_expected is False and not is_propagating:
                    AlertService.create_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        title=f"Cambio crítico DNS ({record.record_type}): {record.domain}",
                        message=f"El registro crítico {record.record_type} de {record.domain} difiere de la referencia esperada.",
                        severity=rule.severity,
                        target_type="dns",
                        target_id=record.id,
                        metadata={"domain": record.domain, "record_type": record.record_type, "critical": True},
                    )
                    triggered = True
                elif record.matches_expected is True:
                    AlertService.auto_resolve_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        target_id=record.id,
                    )
            elif record.last_change_at and record.last_change_at >= recent and not is_propagating:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Cambio crítico DNS ({record.record_type}): {record.domain}",
                    message=f"El registro crítico {record.record_type} de {record.domain} fue modificado en las últimas 24 h.",
                    severity=rule.severity,
                    target_type="dns",
                    target_id=record.id,
                    metadata={"domain": record.domain, "record_type": record.record_type, "critical": True},
                )
                triggered = True
            else:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=record.id,
                )
        return triggered

    @staticmethod
    def _check_dns_latency(rule, threshold):
        """Check if DNS resolution latency is above threshold."""
        from dns_monitor.models import DNSRecord

        records = DNSRecord.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            records = records.filter(id=rule.target_id)

        triggered = False
        for rec in records:
            if rec.response_time_ms and rec.response_time_ms > threshold:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Alta latencia DNS: {rec.domain}",
                    message=f"La resolución de {rec.domain} tardó {rec.response_time_ms}ms (umbral: {threshold}ms).",
                    severity=rule.severity,
                    target_type="dns",
                    target_id=rec.id,
                    metadata={"latency_ms": rec.response_time_ms, "domain": rec.domain},
                )
                triggered = True
            elif rec.response_time_ms is not None and rec.response_time_ms <= threshold:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=rec.id,
                )
        return triggered

    @staticmethod
    def _check_domain_expiring(rule, threshold):
        """Check if any domains are expiring within threshold days."""
        from domain.models import DomainInfo

        domains = DomainInfo.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            domains = domains.filter(id=rule.target_id)

        now = timezone.now()
        threshold_date = now + timedelta(days=int(threshold))
        triggered = False

        for domain in domains:
            exp_dt = domain.expiration_date
            if exp_dt is None and domain.manual_expiration_date is not None:
                from datetime import datetime, timezone as dt_timezone

                exp_dt = datetime.combine(domain.manual_expiration_date, datetime.min.time(), tzinfo=dt_timezone.utc)
            if exp_dt and exp_dt <= threshold_date:
                days_left = (exp_dt - now).days
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Dominio por vencer: {domain.domain}",
                    message=f"El dominio {domain.domain} vence en {days_left} días.",
                    severity=rule.severity,
                    target_type="domain",
                    target_id=domain.id,
                    metadata={"days_left": days_left, "domain": domain.domain},
                )
                triggered = True
            elif exp_dt and exp_dt > threshold_date:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=domain.id,
                )
        return triggered

    @staticmethod
    def _check_domain_unlocked(rule):
        """Check if domain anti-theft EPP lock is disabled."""
        from domain.models import DomainInfo

        domains = DomainInfo.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            domains = domains.filter(id=rule.target_id)

        triggered = False
        for dom in domains:
            if dom.is_locked is False:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Candado de dominio desactivado: {dom.domain}",
                    message=f"El dominio {dom.domain} no tiene candado de transferencia EPP activo (riesgo de Domain Hijacking).",
                    severity=rule.severity,
                    target_type="domain",
                    target_id=dom.id,
                    metadata={"domain": dom.domain},
                )
                triggered = True
            elif dom.is_locked is True:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=dom.id,
                )
        return triggered

    @staticmethod
    def _check_domain_auto_renew_disabled(rule):
        """Alert when domain auto-renewal is explicitly disabled."""
        from domain.models import DomainInfo

        domains = DomainInfo.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            domains = domains.filter(id=rule.target_id)

        triggered = False
        for dom in domains:
            if dom.auto_renew is False:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Renovación automática desactivada: {dom.domain}",
                    message=f"El dominio {dom.domain} tiene la renovación automática (auto-renew) desactivada.",
                    severity=rule.severity,
                    target_type="domain",
                    target_id=dom.id,
                    metadata={"domain": dom.domain, "auto_renew": False},
                )
                triggered = True
            elif dom.auto_renew is True:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=dom.id,
                )
        return triggered

    @staticmethod
    def _check_domain_epp_changed(rule):
        """Alert when unacknowledged EPP/registration changes exist on a domain."""
        from domain.models import DomainChangeHistory, DomainInfo

        domains = DomainInfo.objects.filter(organization_id=rule.organization_id)
        if rule.target_id:
            domains = domains.filter(id=rule.target_id)

        tracked_fields = ("status", "name_servers", "registrar", "is_locked", "auto_renew")
        triggered = False
        for dom in domains:
            unack = bool(
                dom.last_change_at
                and (dom.changes_acknowledged_at is None or dom.last_change_at > dom.changes_acknowledged_at)
            )
            if unack:
                latest_ch = (
                    DomainChangeHistory.objects.filter(
                        domain_info=dom,
                        field_name__in=tracked_fields,
                    )
                    .order_by("-changed_at")
                    .first()
                )
                if latest_ch is not None:
                    AlertService.create_alert(
                        organization_id=rule.organization_id,
                        rule_id=rule.id,
                        title=f"Cambio de registro/EPP en dominio: {dom.domain}",
                        message=f"Cambio sin confirmar en {latest_ch.get_field_name_display()} para {dom.domain}: {latest_ch.old_value[:80] or '—'} -> {latest_ch.new_value[:80] or '—'}.",
                        severity=rule.severity,
                        target_type="domain",
                        target_id=dom.id,
                        metadata={
                            "domain": dom.domain,
                            "field_name": latest_ch.field_name,
                            "changed_at": latest_ch.changed_at.isoformat(),
                        },
                    )
                    triggered = True
                    continue
            AlertService.auto_resolve_alert(
                organization_id=rule.organization_id,
                rule_id=rule.id,
                target_id=dom.id,
            )
        return triggered

    @staticmethod
    def _check_security_score(rule, threshold):
        """Check if any security header targets have score below threshold."""
        from security_headers.models import SecurityHeaderTarget

        targets = SecurityHeaderTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False
        for target in targets:
            # Skip connection/timeout failures (last_score is None or empty grade)
            if target.last_score is None or not (target.last_grade or "").strip():
                continue
            if target.last_score < threshold:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Baja calificación de cabeceras: {target.name}",
                    message=f"La puntuación de cabeceras de seguridad de {target.name} es {target.last_score}/100 (umbral: {threshold}).",
                    severity=rule.severity,
                    target_type="security_headers",
                    target_id=target.id,
                    metadata={"score": target.last_score, "threshold": threshold},
                )
                triggered = True
            else:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
        return triggered

    @staticmethod
    def _check_security_leak(rule):
        """Check if any security header targets are leaking server versions."""
        from security_headers.models import SecurityHeaderTarget

        targets = SecurityHeaderTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False
        for target in targets:
            if target.info_leak_detected:
                leak = target.server_header or target.powered_by_header or "Software expuesto"
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Fuga de servidor detectada: {target.name}",
                    message=f"El sitio {target.name} divulga software/versión ({leak}) en cabeceras HTTP.",
                    severity=rule.severity,
                    target_type="security_headers",
                    target_id=target.id,
                    metadata={"leak": leak, "target_name": target.name},
                )
                triggered = True
            elif target.last_checked_at is not None:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
        return triggered

    @staticmethod
    def _check_security_critical_header_missing(rule):
        """Alert when critical security headers (HSTS or CSP) are absent regardless of total grade."""
        from security_headers.models import SecurityHeaderTarget

        targets = SecurityHeaderTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False
        for target in targets:
            if target.last_checked_at is None or target.last_score is None:
                continue
            missing = []
            if not target.has_hsts:
                missing.append("Strict-Transport-Security")
            if not target.has_csp:
                missing.append("Content-Security-Policy")
            if missing:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Cabecera crítica ausente: {target.name}",
                    message=f"El sitio {target.name} carece de cabeceras críticas de seguridad: {', '.join(missing)}.",
                    severity=rule.severity,
                    target_type="security_headers",
                    target_id=target.id,
                    metadata={"missing_critical_headers": missing, "target_name": target.name},
                )
                triggered = True
            else:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
        return triggered

    @staticmethod
    def _check_api_failed(rule):
        """Check if any API check targets have failed N consecutive times."""
        from api_checks.models import APICheckTarget

        targets = APICheckTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False
        for target in targets:
            if target.last_status not in ("fail", "error"):
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
                continue

            required = max(1, int(getattr(target, "alert_after_failures", 2) or 1))
            recent = list(target.results.order_by("-checked_at").values_list("status", flat=True)[:required])
            if recent and (len(recent) < required or not all(s in ("fail", "error") for s in recent)):
                continue

            AlertService.create_alert(
                organization_id=rule.organization_id,
                rule_id=rule.id,
                title=f"Fallo en endpoint API: {target.name}",
                message=f"El endpoint API {target.name} ({target.url}) falló {required} veces consecutivas.",
                severity=rule.severity,
                target_type="api_check",
                target_id=target.id,
                metadata={
                    "url": target.url,
                    "http_status": target.last_http_status,
                    "consecutive_failures": len(recent) or 1,
                },
            )
            triggered = True
        return triggered

    @staticmethod
    def _check_api_latency(rule, threshold):
        """Check if API check response latency exceeds threshold."""
        from api_checks.models import APICheckTarget

        targets = APICheckTarget.objects.filter(organization_id=rule.organization_id, enabled=True)
        if rule.target_id:
            targets = targets.filter(id=rule.target_id)

        triggered = False
        for target in targets:
            if target.last_response_time_ms and target.last_response_time_ms > threshold:
                AlertService.create_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    title=f"Alta latencia API: {target.name}",
                    message=f"Petición a {target.name} tardó {target.last_response_time_ms}ms (umbral: {threshold}ms).",
                    severity=rule.severity,
                    target_type="api_check",
                    target_id=target.id,
                    metadata={"latency_ms": target.last_response_time_ms, "threshold": threshold},
                )
                triggered = True
            elif target.last_response_time_ms is not None and target.last_response_time_ms <= threshold:
                AlertService.auto_resolve_alert(
                    organization_id=rule.organization_id,
                    rule_id=rule.id,
                    target_id=target.id,
                )
        return triggered


def evaluate(rule: AlertRule) -> EvaluationResult:
    evaluators: dict[str, Callable[[AlertRule], bool]] = {
        "ssl_expiring": lambda r: MetricEvaluators._check_ssl_expiring(r, r.threshold),
        "ssl_grade_below": lambda r: MetricEvaluators._check_ssl_grade(r, r.threshold),
        "ssl_invalid": lambda r: MetricEvaluators._check_ssl_invalid(r),
        "uptime_below": lambda r: MetricEvaluators._check_uptime_below(r, r.threshold),
        "status_down": lambda r: MetricEvaluators._check_status_down(r),
        "response_time_above": lambda r: MetricEvaluators._check_response_time(r, r.threshold),
        "dns_changed": lambda r: MetricEvaluators._check_dns_changed(r),
        "dns_critical_record_changed": lambda r: MetricEvaluators._check_dns_critical_record_changed(r),
        "dns_latency_above": lambda r: MetricEvaluators._check_dns_latency(r, r.threshold),
        "domain_expiring": lambda r: MetricEvaluators._check_domain_expiring(r, r.threshold),
        "domain_unlocked": lambda r: MetricEvaluators._check_domain_unlocked(r),
        "domain_auto_renew_disabled": lambda r: MetricEvaluators._check_domain_auto_renew_disabled(r),
        "domain_epp_changed": lambda r: MetricEvaluators._check_domain_epp_changed(r),
        "security_score_below": lambda r: MetricEvaluators._check_security_score(r, r.threshold),
        "security_leak_detected": lambda r: MetricEvaluators._check_security_leak(r),
        "security_critical_header_missing": lambda r: MetricEvaluators._check_security_critical_header_missing(r),
        "api_check_failed": lambda r: MetricEvaluators._check_api_failed(r),
        "api_latency_above": lambda r: MetricEvaluators._check_api_latency(r, r.threshold),
    }
    evaluator = evaluators.get(rule.condition)
    if evaluator is None:
        raise ValueError("Condición de alerta no soportada.")
    return EvaluationResult(rule.condition, bool(evaluator(rule)))
