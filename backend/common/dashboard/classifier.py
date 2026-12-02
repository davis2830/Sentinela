"""Single source of truth for classifying resource health, staleness, maintenance, and impact.

Closed rules implemented here (OCP — one classifier function per module registered in MODULE_ORDER):
- States: healthy, degraded, down, no_data, paused, maintenance.
- 'down' ONLY means unresponsive/failing or expired; Security Headers F and DNS out-of-ref are 'degraded'.
- Staleness ('sin actualizar'): now - last_check_at > max(3 * cadence, min_stale) -> no_data.
- Guardian offline with 0 active monitors -> no_data ('no afecta monitores'); with N > 0 -> down ('afecta N monitores').
- Uptime targets running on an offline Guardian -> no_data ('guardián desconectado'), NOT down.
- Domains without RDAP/WHOIS expiration date and without manual date -> no_data (never down).
- Active MaintenanceWindow -> state='maintenance' (excluded from Health, Availability, and Pending).
- state_since comes ONLY from real ResourceStateTransition rows (never invented from last_checked_at).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any
from urllib.parse import urlparse

from django.db.models import Count, OuterRef, Subquery
from django.utils import timezone

from alerts.models import Alert, AlertRule
from api_checks.models import APICheckTarget
from common.models import ResourceStateTransition
from dns_monitor.models import DNSRecord
from dns_monitor.services import DNSMonitorService
from domain.models import DomainInfo
from incidents.models import Incident
from maintenance.models import MaintenanceWindow
from monitoring.models import AgentProbe, MonitoringTarget, TargetCoverage
from security_headers.models import SecurityHeaderTarget
from ssl_monitor.models import SSLCertificate

MODULE_ORDER = (
    ("uptime", "Uptime y latencia", "/monitoring"),
    ("api", "Endpoints API", "/api-checks"),
    ("ssl", "Certificados SSL", "/ssl"),
    ("dns", "Registros DNS", "/dns"),
    ("domain", "Dominios", "/domains"),
    ("security", "Cabeceras de seguridad", "/security-headers"),
    ("guardian", "Guardianes", "/senti9"),
)

SEVERITY_RANK = {
    "down": 0,
    "degraded": 1,
    "no_data": 2,
    "maintenance": 3,
    "paused": 4,
    "healthy": 5,
}


@dataclass
class ClassifiedResource:
    id: str
    module: str
    name: str
    state: str
    state_reason: str
    state_since: int | None
    last_check_at: int | None
    cadence_seconds: int
    impact: int
    host: str = ""
    is_stale: bool = False
    acknowledged_by: str | None = None
    acknowledged: bool = False
    alert_id: str | None = None
    incident_id: str | None = None
    incident_origin: str | None = None
    incident_title: str | None = None
    link: str = ""
    can_scan: bool = True
    group_key: str = ""
    meta: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "module": self.module,
            "name": self.name,
            "host": self.host,
            "is_stale": self.is_stale,
            "state": self.state,
            "state_reason": self.state_reason,
            "state_since": self.state_since,
            "last_check_at": self.last_check_at,
            "cadence_seconds": self.cadence_seconds,
            "impact": self.impact,
            "acknowledged": self.acknowledged,
            "acknowledged_by": self.acknowledged_by,
            "alert_id": self.alert_id,
            "incident_id": self.incident_id,
            "incident_origin": self.incident_origin,
            "incident_title": self.incident_title,
            "link": self.link,
            "can_scan": self.can_scan,
            "group_key": self.group_key,
            "meta": self.meta,
        }


def _extract_host(raw: str | None) -> str:
    """Extract normalized lowercase hostname (without scheme, port, path, or leading www.)."""
    val = (raw or "").strip()
    if not val:
        return ""
    parsed = urlparse(val if "://" in val else f"https://{val}")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        host = val.split("/")[0].split(":")[0].strip().lower()
    if host.startswith("www.") and len(host) > 4:
        host = host[4:]
    return host


def _epoch_ms(dt) -> int | None:
    if dt is None:
        return None
    return int(dt.timestamp() * 1000)


def _format_stale_age(seconds: float) -> str:
    mins = max(1, int(seconds // 60))
    if mins < 60:
        return f"sin actualizar hace {mins} min"
    hours = mins // 60
    if hours < 24:
        return f"sin actualizar hace {hours} h"
    days = hours // 24
    return f"sin actualizar hace {days} d"


def _active_maintenance_scope(organization_id, now) -> tuple[bool, set[tuple[str, str]]]:
    """Return (global_maintenance, set of (module_target_type, resource_id_str))."""
    windows = (
        MaintenanceWindow.objects.filter(
            organization_id=organization_id,
            status__in=[MaintenanceWindow.Status.SCHEDULED, MaintenanceWindow.Status.IN_PROGRESS],
        )
        .prefetch_related("targets")
    )
    is_global = False
    scoped: set[tuple[str, str]] = set()
    for win in windows:
        if not win.is_currently_active(at_time=now):
            continue
        targets = list(win.targets.all())
        if not targets:
            is_global = True
            continue
        for wt in targets:
            if wt.target_type == "all" or wt.target_id is None:
                if wt.target_type == "all":
                    is_global = True
                else:
                    scoped.add((wt.target_type, "*"))
            else:
                scoped.add((wt.target_type, str(wt.target_id)))
    return is_global, scoped


def _in_maintenance(is_global: bool, scoped: set[tuple[str, str]], mtype: str, rid: str) -> bool:
    if is_global:
        return True
    return (mtype, "*") in scoped or (mtype, rid) in scoped


def _latest_transitions_map(organization_id) -> dict[tuple[str, str], ResourceStateTransition]:
    """Fetch the most recent ResourceStateTransition per (module, resource_id) in one query."""
    latest_sub = (
        ResourceStateTransition.objects.filter(
            organization_id=organization_id,
            module=OuterRef("module"),
            resource_id=OuterRef("resource_id"),
        )
        .order_by("-transitioned_at")
        .values("id")[:1]
    )
    rows = ResourceStateTransition.objects.filter(
        organization_id=organization_id,
        id__in=Subquery(latest_sub),
    ).only("module", "resource_id", "to_state", "transitioned_at")
    return {(r.module, str(r.resource_id)): r for r in rows}


def _derive_threshold_days(rules: list[AlertRule], condition: str, default_warning: int, default_critical: int) -> tuple[int, int]:
    matched = [r for r in rules if r.condition == condition and r.threshold is not None]
    if not matched:
        return default_warning, default_critical
    warning_vals = [int(round(r.threshold)) for r in matched if r.severity != "critical"]
    critical_vals = [int(round(r.threshold)) for r in matched if r.severity == "critical"]
    all_vals = sorted({int(round(r.threshold)) for r in matched}, reverse=True)
    warn = max(warning_vals) if warning_vals else max(all_vals)
    crit = max(critical_vals) if critical_vals else min(default_critical, max(1, warn - 1))
    return warn, crit


def classify_organization_resources(organization_id, now=None) -> dict[str, Any]:
    """Classify every resource across all 7 modules with a single, consistent rule set."""
    now = now or timezone.now()
    global_maint, scoped_maint = _active_maintenance_scope(organization_id, now)
    latest_trans = _latest_transitions_map(organization_id)

    # Alert rules for SSL & Domain thresholds (single source of truth)
    active_rules = list(
        AlertRule.objects.filter(
            organization_id=organization_id,
            enabled=True,
            target_type__in=[AlertRule.TargetType.SSL, AlertRule.TargetType.DOMAIN],
        ).only("target_type", "condition", "threshold", "severity")
    )
    ssl_warn_days, ssl_crit_days = _derive_threshold_days(active_rules, AlertRule.ConditionType.SSL_EXPIRING, 14, 7)
    dom_warn_days, dom_crit_days = _derive_threshold_days(active_rules, AlertRule.ConditionType.DOMAIN_EXPIRING, 60, 14)

    # Active/acknowledged alerts and open incidents keyed by (target_type, target_id)
    alerts_by_key: dict[tuple[str, str], Alert] = {}
    for al in (
        Alert.objects.filter(
            organization_id=organization_id,
            status__in=[Alert.Status.ACTIVE, Alert.Status.ACKNOWLEDGED],
        )
        .order_by("-created_at")
        .only("id", "status", "target_type", "target_id", "title", "severity", "created_at")
    ):
        if al.target_type and al.target_id:
            key = (al.target_type, str(al.target_id))
            if key not in alerts_by_key:
                alerts_by_key[key] = al

    incidents_by_key: dict[tuple[str, str], Incident] = {}
    open_incidents_all: list[Incident] = list(
        Incident.objects.filter(
            organization_id=organization_id,
        )
        .exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
        .prefetch_related("incident_alerts")
        .order_by("-opened_at")
    )
    for inc in open_incidents_all:
        if inc.target_type and inc.target_id:
            key = (inc.target_type, str(inc.target_id))
            if key not in incidents_by_key:
                incidents_by_key[key] = inc

    # Impact counts via TargetCoverage
    coverages = list(
        TargetCoverage.objects.filter(target__organization_id=organization_id)
        .select_related("target")
        .prefetch_related("dns")
    )
    target_impact: dict[str, int] = {}
    ssl_impact: dict[str, int] = {}
    domain_impact: dict[str, int] = {}
    dns_impact: dict[str, int] = {}
    security_impact: dict[str, int] = {}

    for cov in coverages:
        tid = str(cov.target_id)
        linked_count = (
            (1 if cov.ssl_id else 0)
            + (1 if cov.domain_id else 0)
            + (1 if cov.security_id else 0)
            + cov.dns.count()
        )
        target_impact[tid] = max(1, linked_count)
        if cov.ssl_id:
            ssl_impact[str(cov.ssl_id)] = ssl_impact.get(str(cov.ssl_id), 0) + 1
        if cov.domain_id:
            domain_impact[str(cov.domain_id)] = domain_impact.get(str(cov.domain_id), 0) + 1
        if cov.security_id:
            security_impact[str(cov.security_id)] = security_impact.get(str(cov.security_id), 0) + 1
        for drec in cov.dns.all():
            dns_impact[str(drec.id)] = dns_impact.get(str(drec.id), 0) + 1

    # Guardian probes (evaluate is_online live: now - last_heartbeat <= 45 s)
    probes = list(
        AgentProbe.objects.filter(organization_id=organization_id).annotate(
            active_targets_count=Count("assigned_targets", filter=None)
        )
    )
    probe_active_targets: dict[str, int] = {}
    for row in (
        MonitoringTarget.objects.filter(
            organization_id=organization_id,
            runner_type="agent",
            enabled=True,
            agent_probe_id__isnull=False,
        )
        .values("agent_probe_id")
        .annotate(n=Count("id"))
    ):
        probe_active_targets[str(row["agent_probe_id"])] = row["n"]

    probe_online_map: dict[str, bool] = {}
    for p in probes:
        probe_online_map[str(p.id)] = bool(
            p.enabled
            and not p.revoked_at
            and p.last_heartbeat is not None
            and (now - p.last_heartbeat) <= timedelta(seconds=45)
        )

    def _state_since_ms(module: str, rid: str, current_state: str) -> int | None:
        tr = latest_trans.get((module, rid))
        if tr and tr.to_state == current_state:
            return _epoch_ms(tr.transitioned_at)
        return None

    def _attach_alert_incident(item: ClassifiedResource, alert_target_type: str):
        al = alerts_by_key.get((alert_target_type, item.id))
        inc = incidents_by_key.get((alert_target_type, item.id))
        if al:
            item.alert_id = str(al.id)
            if al.status == Alert.Status.ACKNOWLEDGED:
                item.acknowledged = True
                item.acknowledged_by = "alerta reconocida"
        if inc:
            item.incident_id = str(inc.id)
            item.incident_title = inc.title
            has_linked_alerts = bool(inc.incident_alerts.all())
            item.incident_origin = "automatic" if has_linked_alerts else "manual"
            if inc.acknowledged_at:
                item.acknowledged = True
                item.acknowledged_by = inc.assigned_to_name or "operador"

    resources: list[ClassifiedResource] = []

    # 1. UPTIME (MonitoringTarget)
    for t in MonitoringTarget.objects.filter(organization_id=organization_id).select_related("agent_probe"):
        rid = str(t.id)
        cadence = max(30, int(t.interval or 60))
        stale_threshold = max(3 * cadence, 120)
        is_stale = False
        if not t.enabled:
            state, reason = "paused", "pausado"
        elif _in_maintenance(global_maint, scoped_maint, "monitoring", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif t.target_type == "heartbeat":
            grace = max(0, int(t.heartbeat_grace_seconds or 0))
            if t.last_heartbeat_at is None and t.last_checked_at is None:
                state, reason = "no_data", "esperando primer pulso"
            elif (t.last_status or "").lower() in ("down", "error"):
                state, reason = "down", "pulso vencido o fallido"
            elif t.last_heartbeat_at and now > t.last_heartbeat_at + timedelta(seconds=cadence + grace):
                state, reason = "down", "pulso vencido"
            else:
                state, reason = "healthy", "pulso activo"
        elif t.runner_type == "agent" and t.agent_probe_id and not probe_online_map.get(str(t.agent_probe_id), False):
            # Closed rule: targets on an offline Guardian -> no_data ('guardián desconectado'), NOT down.
            state, reason = "no_data", "guardián desconectado"
        elif t.last_checked_at is None or not t.last_status:
            state, reason = "no_data", "sin mediciones aún"
        elif (now - t.last_checked_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - t.last_checked_at).total_seconds())
        else:
            st = (t.last_status or "").lower()
            if st == "up":
                state = "healthy"
                reason = f"{round(t.last_latency)} ms" if t.last_latency is not None else "operativo"
            elif st == "slow":
                state = "degraded"
                reason = (
                    f"{round(t.last_latency)} ms > {t.max_latency_ms} ms"
                    if t.last_latency is not None
                    else "respuesta lenta"
                )
            else:
                state = "down"
                reason = "sin respuesta"

        item = ClassifiedResource(
            id=rid,
            module="uptime",
            name=t.name,
            host=_extract_host(t.endpoint),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("uptime", rid, state),
            last_check_at=_epoch_ms(t.last_checked_at),
            cadence_seconds=cadence,
            impact=target_impact.get(rid, 1),
            link=f"/monitoring?target={rid}",
            can_scan=t.enabled and t.runner_type != "agent" and t.target_type != "heartbeat",
            group_key=f"uptime:{rid}",
            meta={
                "endpoint": t.endpoint,
                "target_type": t.target_type,
                "latency_limit_ms": t.max_latency_ms,
                "runner_type": t.runner_type,
            },
        )
        _attach_alert_incident(item, "monitoring")
        resources.append(item)

    # 2. API CHECKS (APICheckTarget)
    for t in APICheckTarget.objects.filter(organization_id=organization_id):
        rid = str(t.id)
        cadence = max(30, int(t.check_interval or 60))
        stale_threshold = max(3 * cadence, 120)
        is_stale = False
        if not t.enabled:
            state, reason = "paused", "pausado"
        elif _in_maintenance(global_maint, scoped_maint, "api_check", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif t.last_checked_at is None or not t.last_status:
            state, reason = "no_data", "sin mediciones aún"
        elif (now - t.last_checked_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - t.last_checked_at).total_seconds())
        else:
            st = (t.last_status or "").lower()
            if st == "pass":
                state = "healthy"
                reason = (
                    f"{round(t.last_response_time_ms)} ms"
                    if t.last_response_time_ms is not None
                    else "operativo"
                )
            elif st == "rate_limited":
                state = "degraded"
                reason = f"{t.last_http_status or 429} límite de tasa"
            elif st == "slow":
                state = "degraded"
                reason = (
                    f"{round(t.last_response_time_ms)} ms > {t.expected_response_time_ms} ms"
                    if t.last_response_time_ms is not None
                    else "respuesta lenta"
                )
            else:
                state = "down"
                if t.last_http_status and t.expected_status and t.last_http_status != t.expected_status:
                    reason = f"{t.last_http_status} ≠ {t.expected_status}"
                else:
                    reason = "sin respuesta"

        item = ClassifiedResource(
            id=rid,
            module="api",
            name=t.name,
            host=_extract_host(t.url),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("api", rid, state),
            last_check_at=_epoch_ms(t.last_checked_at),
            cadence_seconds=cadence,
            impact=1,
            link=f"/api-checks?id={rid}",
            can_scan=t.enabled,
            group_key=f"api:{rid}",
            meta={
                "url": t.url,
                "method": t.method,
                "latency_limit_ms": t.expected_response_time_ms,
                "http_status": t.last_http_status,
            },
        )
        _attach_alert_incident(item, "api_check")
        resources.append(item)

    # 3. SSL CERTIFICATES
    for cert in SSLCertificate.objects.filter(organization_id=organization_id):
        rid = str(cert.id)
        cadence = 300
        stale_threshold = 900  # 15 min
        is_stale = False
        days = cert.days_remaining
        if cert.expiration_date is not None:
            days = (cert.expiration_date - now).days

        if _in_maintenance(global_maint, scoped_maint, "ssl", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif cert.last_scanned_at is None:
            state, reason = "no_data", "sin escaneo aún"
        elif (now - cert.last_scanned_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - cert.last_scanned_at).total_seconds())
        elif cert.error_message:
            state, reason = "down", cert.error_message[:90]
        elif not cert.is_valid or (days is not None and days <= 0):
            state = "down"
            reason = f"vencido hace {abs(days)} d" if days is not None and days <= 0 else "certificado inválido"
        elif days is not None and days <= ssl_warn_days:
            state, reason = "degraded", f"vence en {days} d"
        else:
            state = "healthy"
            reason = f"vence en {days} d" if days is not None else "válido"

        item = ClassifiedResource(
            id=rid,
            module="ssl",
            name=f"{cert.domain}:{cert.port}" if cert.port and cert.port != 443 else cert.domain,
            host=_extract_host(cert.domain),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("ssl", rid, state),
            last_check_at=_epoch_ms(cert.last_scanned_at),
            cadence_seconds=cadence,
            impact=ssl_impact.get(rid, 1),
            link=f"/ssl?id={rid}",
            can_scan=True,
            group_key=f"ssl:{rid}",
            meta={
                "domain": cert.domain,
                "days_remaining": days,
                "expiration_date": _epoch_ms(cert.expiration_date),
                "warning_days": ssl_warn_days,
                "critical_days": ssl_crit_days,
            },
        )
        _attach_alert_incident(item, "ssl")
        resources.append(item)

    # 4. DNS RECORDS (out-of-reference is degraded; rotating CDN IPs within same /24 are healthy)
    for rec in DNSRecord.objects.filter(organization_id=organization_id):
        rid = str(rec.id)
        cadence = 300
        stale_threshold = 900  # 15 min
        is_stale = False
        attempt = (rec.last_attempt_status or "unknown").lower()
        prop = (rec.propagation_status or "").lower()

        # Detect intra-/24 (IPv4) or /48 (IPv6) CDN rotation
        is_rotating_cidr = False
        if rec.record_type in ("A", "AAAA") and rec.value:
            if prop == "rotating":
                is_rotating_cidr = True
            elif prop == "propagating" and isinstance(rec.resolver_results, list):
                succ = [rr for rr in rec.resolver_results if isinstance(rr, dict) and rr.get("success") and rr.get("values")]
                if len(succ) >= 2:
                    cidr_sets = [frozenset(DNSMonitorService._values_to_cidr_reference(rr["values"])) for rr in succ]
                    if len(set(cidr_sets)) == 1:
                        is_rotating_cidr = True

        cidr_matches_expected = (
            bool(rec.expected_values)
            and rec.record_type in ("A", "AAAA")
            and DNSMonitorService._evaluate_reference_match(rec.value, rec.expected_values, "cidr") is True
        )

        if _in_maintenance(global_maint, scoped_maint, "dns", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif rec.last_scanned_at is None:
            state, reason = "no_data", "sin escaneo aún"
        elif (now - rec.last_scanned_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - rec.last_scanned_at).total_seconds())
        elif attempt in ("error", "timeout", "nxdomain", "failed") or rec.last_error_message:
            state = "down"
            reason = (rec.last_error_message or rec.last_error_code or "sin respuesta DNS")[:90]
        elif rec.matches_expected is False:
            if is_rotating_cidr and cidr_matches_expected:
                state, reason = "healthy", "rotando (mismo rango /24)"
            else:
                state, reason = "degraded", "fuera de referencia"
        elif is_rotating_cidr:
            state, reason = "healthy", "rotando (mismo rango /24)"
        elif prop == "propagating":
            state, reason = "degraded", "propagando entre resolvers"
        else:
            state = "healthy"
            reason = f"{round(rec.response_time_ms)} ms" if rec.response_time_ms is not None else "resuelto"

        item = ClassifiedResource(
            id=rid,
            module="dns",
            name=f"{rec.domain} ({rec.record_type})",
            host=_extract_host(rec.domain),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("dns", rid, state),
            last_check_at=_epoch_ms(rec.last_scanned_at),
            cadence_seconds=cadence,
            impact=dns_impact.get(rid, 1),
            link=f"/dns?id={rid}",
            can_scan=True,
            group_key=f"dns:{rid}",
            meta={
                "domain": rec.domain,
                "record_type": rec.record_type,
                "last_change_at": _epoch_ms(rec.last_change_at),
                "is_rotating": is_rotating_cidr,
            },
        )
        _attach_alert_incident(item, "dns")
        resources.append(item)

    # 5. DOMAINS & WHOIS (.gt without RDAP/manual -> no_data; unacknowledged changes -> degraded; expired -> down)
    for dom in DomainInfo.objects.filter(organization_id=organization_id):
        rid = str(dom.id)
        cadence = 43200  # 12 h
        stale_threshold = 129600  # 36 h
        is_stale = False
        if dom.expiration_date is not None:
            days = (dom.expiration_date - now).days
        elif dom.manual_expiration_date is not None:
            days = (dom.manual_expiration_date - now.date()).days
        else:
            days = None

        has_unack_changes = bool(
            dom.last_change_at
            and (dom.changes_acknowledged_at is None or dom.last_change_at > dom.changes_acknowledged_at)
        )

        if _in_maintenance(global_maint, scoped_maint, "domain", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif dom.last_scanned_at is None and days is None:
            state, reason = "no_data", "sin escaneo aún"
        elif dom.last_scanned_at is not None and (now - dom.last_scanned_at).total_seconds() > stale_threshold and days is None:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - dom.last_scanned_at).total_seconds())
        elif days is None:
            state, reason = "no_data", "sin datos del registro · definir fecha manual"
        elif days <= 0:
            state, reason = "down", f"vencido hace {abs(days)} d"
        elif has_unack_changes:
            state, reason = "degraded", "cambios sin confirmar"
        elif days <= dom_crit_days:
            state, reason = "degraded", f"vence en {days} d"
        elif days <= dom_warn_days or (days <= 30 and dom.auto_renew is not True):
            state, reason = "degraded", f"vence en {days} d" + (" · sin renovar auto" if dom.auto_renew is not True else "")
        elif dom.last_scanned_at is not None and (now - dom.last_scanned_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - dom.last_scanned_at).total_seconds())
        else:
            state, reason = "healthy", f"vence en {days} d"

        item = ClassifiedResource(
            id=rid,
            module="domain",
            name=dom.domain,
            host=_extract_host(dom.domain),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_epoch_ms(dom.last_change_at) if has_unack_changes else _state_since_ms("domain", rid, state),
            last_check_at=_epoch_ms(dom.last_scanned_at),
            cadence_seconds=cadence,
            impact=domain_impact.get(rid, 1),
            link=f"/domains?id={rid}",
            can_scan=True,
            group_key=f"domain:{rid}",
            meta={
                "days_remaining": days,
                "auto_renew": dom.auto_renew,
                "has_unacknowledged_changes": has_unack_changes,
                "warning_days": dom_warn_days,
                "critical_days": dom_crit_days,
                "needs_manual_date": days is None,
            },
        )
        _attach_alert_incident(item, "domain")
        resources.append(item)

    # 6. SECURITY HEADERS (F grade is degraded, never down; only connection/timeout error is down)
    from security_headers.models import SecurityHeaderResult

    latest_sec_err_sub = (
        SecurityHeaderResult.objects.filter(target_id=OuterRef("pk"))
        .order_by("-checked_at")
        .values("error_message")[:1]
    )
    for sec in SecurityHeaderTarget.objects.filter(organization_id=organization_id).annotate(
        latest_error=Subquery(latest_sec_err_sub)
    ):
        rid = str(sec.id)
        cadence = 3600  # 1 h
        stale_threshold = 10800  # 3 h
        is_stale = False
        grade = (sec.last_grade or "").strip().upper()
        latest_err = (getattr(sec, "latest_error", None) or "").strip()
        if not sec.enabled:
            state, reason = "paused", "pausado"
        elif _in_maintenance(global_maint, scoped_maint, "security_headers", rid):
            state, reason = "maintenance", "en mantenimiento"
        elif sec.last_checked_at is None:
            state, reason = "no_data", "sin escaneo aún"
        elif (now - sec.last_checked_at).total_seconds() > stale_threshold:
            is_stale = True
            state, reason = "no_data", _format_stale_age((now - sec.last_checked_at).total_seconds())
        elif latest_err or sec.last_score is None:
            state = "down"
            reason = "sin respuesta" if "timeout" in latest_err.lower() or "connection" in latest_err.lower() else (latest_err[:90] or "error de conexión")
        elif grade in ("A+", "A", "B") and not sec.info_leak_detected and sec.has_csp:
            state, reason = "healthy", f"grado {grade} ({sec.last_score}/100)"
        else:
            state = "degraded"
            if grade == "F":
                reason = f"grado F ({sec.last_score}/100)"
            elif sec.info_leak_detected:
                reason = f"fuga de información · grado {grade or '?'}"
            elif grade in ("A+", "A", "B") and not sec.has_csp:
                reason = f"falta CSP · grado {grade} ({sec.last_score}/100)"
            else:
                reason = f"grado {grade or '?'} ({sec.last_score}/100)"

        item = ClassifiedResource(
            id=rid,
            module="security",
            name=sec.name,
            host=_extract_host(sec.url),
            is_stale=is_stale,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("security", rid, state),
            last_check_at=_epoch_ms(sec.last_checked_at),
            cadence_seconds=cadence,
            impact=security_impact.get(rid, 1),
            link=f"/security-headers?id={rid}",
            can_scan=sec.enabled,
            group_key=f"security:{rid}",
            meta={
                "url": sec.url,
                "score": sec.last_score,
                "grade": grade,
            },
        )
        _attach_alert_incident(item, "security_headers")
        resources.append(item)

    # 7. GUARDIANS (Senti9 AgentProbe — live is_online <= 45 s)
    for probe in probes:
        rid = str(probe.id)
        cadence = 10
        affected = probe_active_targets.get(rid, 0)
        is_online = probe_online_map.get(rid, False)
        if not probe.enabled or probe.revoked_at:
            state, reason = "paused", "revocado" if probe.revoked_at else "pausado"
        elif is_online:
            state = "healthy"
            reason = f"conectado · {affected} monitores" if affected > 0 else "conectado"
        elif affected == 0:
            state = "no_data"
            reason = "guardián desconectado · no afecta monitores"
        else:
            state = "down"
            reason = f"guardián desconectado · afecta {affected} {'monitor' if affected == 1 else 'monitores'}"

        item = ClassifiedResource(
            id=rid,
            module="guardian",
            name=probe.name,
            host="",
            is_stale=not is_online,
            state=state,
            state_reason=reason,
            state_since=_state_since_ms("guardian", rid, state) or (_epoch_ms(probe.last_heartbeat) if not is_online and probe.last_heartbeat else None),
            last_check_at=_epoch_ms(probe.last_heartbeat),
            cadence_seconds=cadence,
            impact=max(1, affected),
            link=f"/senti9?id={rid}",
            can_scan=False,
            group_key=f"guardian:{rid}",
            meta={
                "affected_monitors": affected,
                "version": probe.version,
                "is_online": is_online,
            },
        )
        _attach_alert_incident(item, "agent_probe")
        resources.append(item)

    # Standalone open incidents not already tied to a classified resource,
    # excluding incidents tied to paused resources (Health and Pending stay coherent).
    matched_incident_ids = {r.incident_id for r in resources if r.incident_id}
    resource_by_target_key = {}
    target_type_for_mod = {
        "uptime": "monitoring",
        "api": "api_check",
        "ssl": "ssl",
        "dns": "dns",
        "domain": "domain",
        "security": "security_headers",
        "guardian": "agent_probe",
    }
    for r in resources:
        tt = target_type_for_mod.get(r.module)
        if tt:
            resource_by_target_key[(tt, r.id)] = r

    orphan_open_incidents = []
    for inc in open_incidents_all:
        if str(inc.id) in matched_incident_ids:
            continue
        linked = resource_by_target_key.get((inc.target_type, str(inc.target_id))) if inc.target_id else None
        if linked and linked.state in ("paused", "maintenance"):
            continue
        orphan_open_incidents.append(inc)

    return {
        "resources": resources,
        "open_incidents": open_incidents_all,
        "orphan_open_incidents": orphan_open_incidents,
        "resource_by_target_key": resource_by_target_key,
        "ssl_thresholds": {"warning_days": ssl_warn_days, "critical_days": ssl_crit_days},
        "domain_thresholds": {"warning_days": dom_warn_days, "critical_days": dom_crit_days},
    }
