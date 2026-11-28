import type { AgentProbe } from "../types/agent_probe";
import type { Alert } from "../types/alerts";
import type { APICheckTarget } from "../types/api_checks";
import type { DNSRecord } from "../types/dns";
import type { DomainInfo } from "../types/domain";
import type { Incident } from "../types/incidents";
import type { MonitoringTarget } from "../types/monitoring";
import type { SecurityHeaderTarget } from "../types/security_headers";
import type { SSLCertificate } from "../types/ssl";

export type DashboardResourceType =
  | "monitoring"
  | "api_check"
  | "ssl"
  | "domain"
  | "dns"
  | "security"
  | "alert"
  | "incident"
  | "agent";

export type DashboardModuleFilter =
  | "monitoring"
  | "api"
  | "ssl"
  | "dns"
  | "domain"
  | "security"
  | "agent"
  | "alerts";

export type DashboardHealthFilter = "healthy" | "degraded" | "down" | "unknown";
export type DashboardSeverity = "critical" | "warning" | "healthy" | "unknown";

export interface DashboardFilterState {
  view: "attention" | "all";
  health: DashboardHealthFilter | null;
  module: DashboardModuleFilter | null;
}

export type DashboardRawItem =
  | MonitoringTarget
  | APICheckTarget
  | SSLCertificate
  | DomainInfo
  | DNSRecord
  | SecurityHeaderTarget
  | Alert
  | Incident
  | AgentProbe;

export interface DashboardAttentionItem {
  key: string;
  id: string;
  type: DashboardResourceType;
  module: DashboardModuleFilter;
  moduleLabel: string;
  chipLabel: string;
  title: string;
  subtitle: string;
  reason: string;
  severity: DashboardSeverity;
  health: DashboardHealthFilter;
  impactRank: number;
  statusLabel: string;
  metricLabel?: string;
  occurredAt: number | null;
  sinceAt: number | null;
  urgencyAt: number | null;
  path: string;
  detailPath: string;
  canScan: boolean;
  linkedAlertId?: string | null;
  linkedIncidentId?: string | null;
  linkedAlertsCount?: number;
  details: Array<{ label: string; value: string }>;
  raw: DashboardRawItem;
}

export interface DashboardActivityEvent {
  id: string;
  title: string;
  changeLabel: string;
  moduleLabel: string;
  occurredAt: number;
  category: "operations" | "changes";
  severity: DashboardSeverity;
  type: DashboardResourceType | "audit";
  path: string;
}

export interface AuditLogItem {
  id: string;
  user_email?: string;
  action: string;
  module: string;
  result: string;
  ip_address?: string;
  description: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface DashboardSourceData {
  monitoring: MonitoringTarget[];
  apiChecks: APICheckTarget[];
  ssl: SSLCertificate[];
  domains: DomainInfo[];
  dns: DNSRecord[];
  security: SecurityHeaderTarget[];
  alerts: Alert[];
  incidents: Incident[];
  agents: AgentProbe[];
}

const moduleMeta: Record<
  DashboardModuleFilter,
  { label: string; chip: string; path: string }
> = {
  monitoring: { label: "Uptime y latencia", chip: "Uptime", path: "/monitoring" },
  api: { label: "Endpoints API", chip: "API", path: "/api-checks" },
  ssl: { label: "Certificados SSL", chip: "SSL", path: "/ssl" },
  dns: { label: "Registros DNS", chip: "DNS", path: "/dns" },
  domain: { label: "Dominios WHOIS", chip: "Dominios", path: "/domains" },
  security: {
    label: "Cabeceras de seguridad",
    chip: "Cabeceras",
    path: "/security-headers",
  },
  agent: { label: "Guardianes Senti9", chip: "Guardianes", path: "/senti9" },
  alerts: { label: "Alertas", chip: "Alertas", path: "/alerts" },
};

export const dashboardModuleMeta = moduleMeta;

const toEpoch = (value?: string | null) => {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const displayDate = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("es-GT", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Sin datos";

const makeItem = (
  item: Omit<
    DashboardAttentionItem,
    "moduleLabel" | "chipLabel" | "path" | "detailPath"
  > & {
    moduleLabel?: string;
    chipLabel?: string;
    path?: string;
    detailPath?: string;
  },
): DashboardAttentionItem => {
  const basePath = item.path ?? moduleMeta[item.module].path;
  return {
    ...item,
    moduleLabel: item.moduleLabel ?? moduleMeta[item.module].label,
    chipLabel: item.chipLabel ?? moduleMeta[item.module].chip,
    path: basePath,
    detailPath: item.detailPath ?? `${basePath}?selected=${item.id}`,
  };
};

function effectiveDomainDays(domain: DomainInfo): number | null {
  if (
    domain.effective_days_until_expiration !== undefined &&
    domain.effective_days_until_expiration !== null
  ) {
    return domain.effective_days_until_expiration;
  }
  if (
    domain.days_until_expiration !== undefined &&
    domain.days_until_expiration !== null
  ) {
    return domain.days_until_expiration;
  }
  const iso =
    domain.effective_expiration_date ||
    domain.expiration_date ||
    (domain.manual_expiration_date
      ? `${domain.manual_expiration_date}T00:00:00Z`
      : null);
  if (!iso) return null;
  const end = new Date(iso).getTime();
  if (Number.isNaN(end)) return null;
  return Math.floor((end - Date.now()) / (24 * 60 * 60 * 1000));
}

export function buildDashboardItems(
  source: DashboardSourceData,
): DashboardAttentionItem[] {
  const now = Date.now();
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  const openIncidentIds = new Set(source.incidents.map((incident) => incident.id));

  const alertsByIncident = new Map<string, number>();
  const activeAlertByTargetId = new Map<string, Alert>();
  source.alerts.forEach((alert) => {
    if (alert.incident_id && openIncidentIds.has(alert.incident_id)) {
      alertsByIncident.set(
        alert.incident_id,
        (alertsByIncident.get(alert.incident_id) ?? 0) + 1,
      );
    }
    if (alert.target_id && !activeAlertByTargetId.has(alert.target_id)) {
      activeAlertByTargetId.set(alert.target_id, alert);
    }
  });

  const openIncidentByTargetId = new Map<string, Incident>();
  source.incidents.forEach((incident) => {
    const targetId = (incident as unknown as { target_id?: string | null })
      .target_id;
    if (targetId && !openIncidentByTargetId.has(targetId)) {
      openIncidentByTargetId.set(targetId, incident);
    }
  });

  const result: DashboardAttentionItem[] = [];

  // 1. Uptime y latencia (HTTP, HTTPS, TCP, DNS, API, SSL targets)
  source.monitoring.forEach((target) => {
    const paused = target.enabled === false;
    const status = target.last_status?.toLowerCase() ?? "unknown";
    const critical = !paused && (status === "down" || status === "error");
    const warning = !paused && status === "slow";
    const healthy = !paused && status === "up";
    const checkedAt = toEpoch(target.last_checked_at);

    result.push(
      makeItem({
        key: `monitoring:${target.id}`,
        id: target.id,
        type: "monitoring",
        module: "monitoring",
        title: target.name,
        subtitle: target.endpoint,
        reason: paused
          ? "Monitor pausado"
          : critical
            ? "Caído"
            : warning
              ? target.last_latency != null
                ? `Lento (${Math.round(target.last_latency)} ms)`
                : "Latencia degradada"
              : healthy
                ? "Saludable"
                : "Sin medición",
        severity: critical
          ? "critical"
          : warning
            ? "warning"
            : healthy
              ? "healthy"
              : "unknown",
        health: critical
          ? "down"
          : warning
            ? "degraded"
            : healthy
              ? "healthy"
              : "unknown",
        impactRank: critical ? 1 : warning ? 2 : healthy ? 4 : 5,
        statusLabel: paused
          ? "Pausado"
          : critical
            ? "Caído"
            : warning
              ? "Degradado"
              : healthy
                ? "Saludable"
                : "Sin datos",
        metricLabel:
          target.last_latency != null
            ? `${Math.round(target.last_latency)} ms`
            : undefined,
        occurredAt: checkedAt,
        sinceAt: checkedAt,
        urgencyAt: checkedAt,
        canScan: !paused,
        linkedAlertId: activeAlertByTargetId.get(target.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(target.id)?.id ?? null,
        details: [
          { label: "Tipo", value: target.target_type.toUpperCase() },
          { label: "Última medición", value: displayDate(target.last_checked_at) },
          {
            label: "Latencia",
            value:
              target.last_latency != null
                ? `${Math.round(target.last_latency)} ms`
                : "Sin datos",
          },
          {
            label: "Ejecutor",
            value: target.runner_type === "agent" ? "Guardián Senti9" : "Cloud",
          },
        ],
        raw: target,
      }),
    );
  });

  // 2. Endpoints API
  source.apiChecks.forEach((target) => {
    const paused = target.enabled === false;
    const status = target.last_status?.toLowerCase() ?? "unknown";
    const critical = !paused && (status === "fail" || status === "error");
    const warning = !paused && (status === "slow" || status === "rate_limited");
    const healthy = !paused && (status === "pass" || status === "up");
    const checkedAt = toEpoch(target.last_checked_at);
    const sinceAt = toEpoch(target.failing_since) ?? checkedAt;

    const shortReason = paused
      ? "Monitor pausado"
      : critical
        ? target.failure_reason ||
          (target.last_http_status != null &&
          target.last_http_status !== target.expected_status
            ? `${target.last_http_status} ≠ ${target.expected_status}`
            : "Fallo en comprobación")
        : status === "rate_limited"
          ? "HTTP 429 · límite de velocidad"
          : warning
            ? target.last_response_time_ms != null
              ? `Lento (${Math.round(target.last_response_time_ms)} ms > ${target.expected_response_time_ms} ms)`
              : "Respuesta lenta"
            : healthy
              ? "Saludable"
              : "Sin medición";

    result.push(
      makeItem({
        key: `api_check:${target.id}`,
        id: target.id,
        type: "api_check",
        module: "api",
        title: target.name,
        subtitle: `${target.method} ${target.url}`,
        reason: shortReason,
        severity: critical
          ? "critical"
          : warning
            ? "warning"
            : healthy
              ? "healthy"
              : "unknown",
        health: critical
          ? "down"
          : warning
            ? "degraded"
            : healthy
              ? "healthy"
              : "unknown",
        impactRank: critical ? 1 : warning ? 2 : healthy ? 4 : 5,
        statusLabel: paused
          ? "Pausado"
          : critical
            ? "Con fallo"
            : status === "rate_limited"
              ? "Límite 429"
              : warning
                ? "Degradado"
                : healthy
                  ? "Saludable"
                  : "Sin datos",
        metricLabel:
          target.last_response_time_ms != null
            ? `${Math.round(target.last_response_time_ms)} ms`
            : undefined,
        occurredAt: checkedAt,
        sinceAt,
        urgencyAt: sinceAt,
        canScan: !paused,
        linkedAlertId: activeAlertByTargetId.get(target.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(target.id)?.id ?? null,
        details: [
          { label: "Método", value: target.method },
          {
            label: "HTTP",
            value:
              target.last_http_status != null
                ? `${target.last_http_status} (esp. ${target.expected_status})`
                : "Sin datos",
          },
          { label: "Última medición", value: displayDate(target.last_checked_at) },
          {
            label: "Latencia",
            value:
              target.last_response_time_ms != null
                ? `${Math.round(target.last_response_time_ms)} ms`
                : "Sin datos",
          },
        ],
        raw: target,
      }),
    );
  });

  // 3. Certificados SSL
  source.ssl.forEach((certificate) => {
    const days = certificate.days_remaining;
    const unknown = !certificate.last_scanned_at;
    const critical = !unknown && (!certificate.is_valid || (days != null && days <= 7));
    const warning = !unknown && !critical && days != null && days <= 30;
    const scannedAt = toEpoch(certificate.last_scanned_at);

    result.push(
      makeItem({
        key: `ssl:${certificate.id}`,
        id: certificate.id,
        type: "ssl",
        module: "ssl",
        title: certificate.domain,
        subtitle: certificate.issuer || "Certificado TLS",
        reason: unknown
          ? "Sin escanear"
          : !certificate.is_valid
            ? certificate.error_message || "Certificado inválido"
            : days != null && days <= 0
              ? "Certificado vencido"
              : days != null && days <= 30
                ? `Vence en ${days} d`
                : "Vigente",
        severity: unknown
          ? "unknown"
          : critical
            ? "critical"
            : warning
              ? "warning"
              : "healthy",
        health: unknown
          ? "unknown"
          : critical
            ? "down"
            : warning
              ? "degraded"
              : "healthy",
        impactRank: critical ? 0 : warning ? 2 : unknown ? 5 : 4,
        statusLabel: unknown
          ? "Sin datos"
          : !certificate.is_valid
            ? "Certificado inválido"
            : days != null && days <= 0
              ? "Vencido"
              : warning || critical
                ? `Vence en ${days} d`
                : "Saludable",
        metricLabel: days != null ? `${days} d` : undefined,
        occurredAt: scannedAt,
        sinceAt: scannedAt,
        urgencyAt: toEpoch(certificate.expiration_date),
        canScan: true,
        linkedAlertId: activeAlertByTargetId.get(certificate.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(certificate.id)?.id ?? null,
        details: [
          { label: "Validez", value: certificate.is_valid ? "Válido" : "Inválido" },
          { label: "Vencimiento", value: displayDate(certificate.expiration_date) },
          { label: "Días restantes", value: days != null ? `${days} d` : "Sin datos" },
          { label: "Último escaneo", value: displayDate(certificate.last_scanned_at) },
        ],
        raw: certificate,
      }),
    );
  });

  // 4. Dominios WHOIS — aligned 1-to-1 with useDomains.ts (never false-critical on .gt without RDAP!)
  source.domains.forEach((domain) => {
    const days = effectiveDomainDays(domain);
    const hasScanned = Boolean(domain.last_scanned_at);
    const scannedAt = toEpoch(domain.last_scanned_at);

    let severity: DashboardSeverity;
    let health: DashboardHealthFilter;
    let statusLabel: string;
    let reason: string;
    let impactRank = 5;

    if (!hasScanned && days === null && !domain.error_message) {
      severity = "unknown";
      health = "unknown";
      statusLabel = "Sin escanear";
      reason = "Pendiente de primera consulta";
    } else if (days !== null) {
      if (days <= 0) {
        severity = "critical";
        health = "down";
        statusLabel = "Dominio vencido";
        reason = `Venció hace ${Math.abs(days)} d`;
        impactRank = 0;
      } else if (days <= 14) {
        severity = "critical";
        health = "down";
        statusLabel = "Vence pronto";
        reason = `Vence en ${days} d`;
        impactRank = 0;
      } else if (domain.has_unacknowledged_changes) {
        severity = "warning";
        health = "degraded";
        statusLabel = "Con cambios";
        reason = "Cambios en registro sin revisar";
        impactRank = 2;
      } else if (days <= 60) {
        severity = "warning";
        health = "degraded";
        statusLabel = "Por vencer";
        reason = `Vence en ${days} d`;
        impactRank = 2;
      } else if (domain.is_locked === false) {
        severity = "warning";
        health = "degraded";
        statusLabel = "Desbloqueado";
        reason = "Bloqueo de transferencia inactivo";
        impactRank = 2;
      } else {
        severity = "healthy";
        health = "healthy";
        statusLabel = "Saludable";
        reason = `Vence en ${days} d`;
        impactRank = 4;
      }
    } else if (domain.has_unacknowledged_changes) {
      severity = "warning";
      health = "degraded";
      statusLabel = "Con cambios";
      reason = "Cambios en registro sin revisar";
      impactRank = 2;
    } else {
      // TLD without RDAP/WHOIS (e.g. .gt) and no manual expiration date -> neutral/unknown, NEVER false red critical
      severity = "unknown";
      health = "unknown";
      statusLabel = "Sin datos del registro";
      reason = "Sin datos RDAP · agrega fecha manual";
      impactRank = 5;
    }

    result.push(
      makeItem({
        key: `domain:${domain.id}`,
        id: domain.id,
        type: "domain",
        module: "domain",
        title: domain.domain,
        subtitle: domain.registrar || "Registro WHOIS / RDAP",
        reason,
        severity,
        health,
        impactRank,
        statusLabel,
        metricLabel: days != null ? `${days} d` : undefined,
        occurredAt: scannedAt,
        sinceAt: toEpoch(domain.last_change_at) ?? scannedAt,
        urgencyAt: toEpoch(
          domain.effective_expiration_date || domain.expiration_date,
        ),
        canScan: true,
        linkedAlertId: activeAlertByTargetId.get(domain.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(domain.id)?.id ?? null,
        details: [
          { label: "Registrador", value: domain.registrar || "Sin datos" },
          {
            label: "Vencimiento",
            value:
              domain.effective_expiration_date || domain.expiration_date
                ? displayDate(
                    domain.effective_expiration_date || domain.expiration_date,
                  )
                : domain.manual_expiration_date || "Sin fecha registrada",
          },
          {
            label: "Bloqueo",
            value:
              domain.is_locked === true
                ? "Activo"
                : domain.is_locked === false
                  ? "Desactivado"
                  : "Sin datos",
          },
          { label: "Último escaneo", value: displayDate(domain.last_scanned_at) },
        ],
        raw: domain,
      }),
    );
  });

  // 5. Registros DNS
  source.dns.forEach((record) => {
    const changedAt = toEpoch(record.last_change_at);
    const scannedAt = toEpoch(record.last_scanned_at);
    const unknown = !record.last_scanned_at;
    const failed =
      !unknown &&
      (record.last_attempt_status === "error" ||
        record.propagation_status === "error");
    const mismatch = !unknown && record.matches_expected === false;
    const recentlyChanged =
      !unknown && changedAt != null && changedAt >= oneDayAgo;
    const critical = failed || mismatch;
    const warning = !critical && recentlyChanged;

    result.push(
      makeItem({
        key: `dns:${record.id}`,
        id: record.id,
        type: "dns",
        module: "dns",
        title: `${record.domain} · ${record.record_type}`,
        subtitle: record.value || "Sin valor resuelto",
        reason: unknown
          ? "Sin escanear"
          : failed
            ? record.last_error_message || "Error de resolución DNS"
            : mismatch
              ? "Valor difiere de la referencia"
              : recentlyChanged
                ? "Valor modificado en 24 h"
                : "Saludable",
        severity: unknown
          ? "unknown"
          : critical
            ? "critical"
            : warning
              ? "warning"
              : "healthy",
        health: unknown
          ? "unknown"
          : critical
            ? "down"
            : warning
              ? "degraded"
              : "healthy",
        impactRank: critical ? 1 : warning ? 2 : unknown ? 5 : 4,
        statusLabel: unknown
          ? "Sin datos"
          : failed
            ? "Error DNS"
            : mismatch
              ? "Valor inesperado"
              : recentlyChanged
                ? "Cambio reciente"
                : "Saludable",
        metricLabel: record.ttl != null ? `TTL ${record.ttl}` : undefined,
        occurredAt: changedAt ?? scannedAt,
        sinceAt: changedAt ?? scannedAt,
        urgencyAt: changedAt ?? scannedAt,
        canScan: true,
        linkedAlertId: activeAlertByTargetId.get(record.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(record.id)?.id ?? null,
        details: [
          { label: "Tipo", value: record.record_type },
          { label: "Valor", value: record.value || "Sin datos" },
          { label: "Último cambio", value: displayDate(record.last_change_at) },
          { label: "Último escaneo", value: displayDate(record.last_scanned_at) },
        ],
        raw: record,
      }),
    );
  });

  // 6. Cabeceras de seguridad
  source.security.forEach((target) => {
    const paused = target.enabled === false;
    const unknown = paused || target.last_score == null;
    const critical = !unknown && target.last_score! < 50;
    const warning =
      !unknown &&
      !critical &&
      (target.last_score! < 70 || target.info_leak_detected);
    const checkedAt = toEpoch(target.last_checked_at);

    result.push(
      makeItem({
        key: `security:${target.id}`,
        id: target.id,
        type: "security",
        module: "security",
        title: target.name,
        subtitle: target.url,
        reason: paused
          ? "Auditoría pausada"
          : unknown
            ? "Sin analizar"
            : target.info_leak_detected
              ? `Grado ${target.last_grade || "—"} (${target.last_score} pts) · fuga de servidor`
              : `${target.last_grade ? `Grado ${target.last_grade} · ` : ""}${target.last_score}/100`,
        severity: unknown
          ? "unknown"
          : critical
            ? "critical"
            : warning
              ? "warning"
              : "healthy",
        health: unknown
          ? "unknown"
          : critical
            ? "down"
            : warning
              ? "degraded"
              : "healthy",
        impactRank: critical ? 1 : warning ? 2 : unknown ? 5 : 4,
        statusLabel: paused
          ? "Pausado"
          : unknown
            ? "Sin datos"
            : critical
              ? `Crítico (${target.last_grade || target.last_score})`
              : warning
                ? `Advertencia (${target.last_grade || target.last_score})`
                : "Saludable",
        metricLabel:
          target.last_score != null ? `${target.last_score}/100` : undefined,
        occurredAt: checkedAt,
        sinceAt: checkedAt,
        urgencyAt: checkedAt,
        canScan: !paused,
        linkedAlertId: activeAlertByTargetId.get(target.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(target.id)?.id ?? null,
        details: [
          {
            label: "Puntuación",
            value:
              target.last_score != null ? `${target.last_score}/100` : "Sin datos",
          },
          { label: "Grado", value: target.last_grade || "Sin datos" },
          {
            label: "Fuga de servidor",
            value: target.info_leak_detected ? "Detectada" : "No detectada",
          },
          { label: "Último análisis", value: displayDate(target.last_checked_at) },
        ],
        raw: target,
      }),
    );
  });

  // 7. Guardianes Senti9 — severity strictly proportional to real impact!
  source.agents.forEach((agent) => {
    const revoked = Boolean(agent.revoked_at);
    const paused = !revoked && agent.enabled === false;
    const pending = !revoked && !paused && !agent.last_heartbeat;
    const online = !revoked && !paused && !pending && (agent.is_online || agent.status === "online");
    const impactCount =
      agent.active_targets_count ?? agent.assigned_targets_count ?? 0;
    const heartbeatAt = toEpoch(agent.last_heartbeat);
    const createdAt = toEpoch(agent.created_at);

    let severity: DashboardSeverity = "healthy";
    let health: DashboardHealthFilter = "healthy";
    let statusLabel = "Saludable";
    let reason =
      impactCount > 0
        ? `${impactCount} ${impactCount === 1 ? "monitor interno" : "monitores internos"}`
        : "Sin monitores asignados";
    let impactRank = 4;

    if (revoked) {
      severity = "unknown";
      health = "unknown";
      statusLabel = "Revocado";
      reason = "Token revocado";
      impactRank = 5;
    } else if (paused) {
      severity = "unknown";
      health = "unknown";
      statusLabel = "Pausado";
      reason = "Guardián pausado";
      impactRank = 5;
    } else if (pending) {
      severity = "warning";
      health = "degraded";
      statusLabel = "Esperando señal";
      reason = "Registrado · sin señal inicial";
      impactRank = 3;
    } else if (!online) {
      statusLabel = "Guardián desconectado";
      if (impactCount > 0) {
        severity = "critical";
        health = "down";
        reason = `afecta ${impactCount} ${impactCount === 1 ? "monitor" : "monitores"}`;
        impactRank = 0;
      } else {
        // 0 monitors impacted -> amber warning, NOT red critical
        severity = "warning";
        health = "degraded";
        reason = "0 monitores afectados";
        impactRank = 3;
      }
    }

    result.push(
      makeItem({
        key: `agent:${agent.id}`,
        id: agent.id,
        type: "agent",
        module: "agent",
        title: agent.name,
        subtitle: agent.hostname || agent.ip_address || "Guardián Senti9",
        reason,
        severity,
        health,
        impactRank,
        statusLabel,
        metricLabel: `${impactCount} ${impactCount === 1 ? "monitor" : "monitores"}`,
        occurredAt: heartbeatAt ?? createdAt,
        sinceAt: pending ? createdAt : heartbeatAt,
        urgencyAt: pending ? createdAt : heartbeatAt,
        canScan: false,
        detailPath: "/senti9",
        linkedAlertId: activeAlertByTargetId.get(agent.id)?.id ?? null,
        linkedIncidentId: openIncidentByTargetId.get(agent.id)?.id ?? null,
        details: [
          { label: "Estado", value: statusLabel },
          { label: "Última señal", value: displayDate(agent.last_heartbeat) },
          { label: "Versión", value: agent.version ? `v${agent.version}` : "Sin datos" },
          {
            label: "Monitores asignados",
            value: String(agent.assigned_targets_count ?? 0),
          },
        ],
        raw: agent,
      }),
    );
  });

  // 8. Incidentes activos
  source.incidents.forEach((incident) => {
    const critical = incident.priority === "critical";
    const linkedAlertsCount = Math.max(
      incident.alerts_count || 0,
      alertsByIncident.get(incident.id) ?? 0,
    );
    const openedAt = toEpoch(incident.opened_at);
    result.push(
      makeItem({
        key: `incident:${incident.id}`,
        id: incident.id,
        type: "incident",
        module: "alerts",
        chipLabel: "Incidente",
        title: incident.title,
        subtitle: incident.impacted_service || incident.description || "Incidente activo",
        reason: `Prioridad ${incident.priority} · ${incident.status}`,
        severity: critical ? "critical" : "warning",
        health: critical ? "down" : "degraded",
        impactRank: critical ? 0 : 1,
        statusLabel: `Incidente ${incident.status}`,
        metricLabel: linkedAlertsCount
          ? `${linkedAlertsCount} alertas`
          : undefined,
        occurredAt: openedAt,
        sinceAt: openedAt,
        urgencyAt: openedAt,
        canScan: false,
        linkedIncidentId: incident.id,
        linkedAlertsCount,
        path: "/incidents",
        detailPath: "/incidents",
        details: [
          { label: "Prioridad", value: incident.priority },
          { label: "Estado", value: incident.status },
          { label: "Abierto", value: displayDate(incident.opened_at) },
          { label: "Alertas vinculadas", value: String(linkedAlertsCount) },
        ],
        raw: incident,
      }),
    );
  });

  // 9. Alertas activas no absorbidas por un incidente abierto
  source.alerts.forEach((alert) => {
    if (alert.incident_id && openIncidentIds.has(alert.incident_id)) return;
    const critical = alert.severity === "critical";
    const triggeredAt = toEpoch(alert.triggered_at);
    result.push(
      makeItem({
        key: `alert:${alert.id}`,
        id: alert.id,
        type: "alert",
        module: "alerts",
        title: alert.title,
        subtitle: alert.message,
        reason: alert.message || `Alerta ${alert.severity}`,
        severity: critical ? "critical" : "warning",
        health: critical ? "down" : "degraded",
        impactRank: critical ? 1 : 2,
        statusLabel: `Alerta ${alert.severity}`,
        metricLabel:
          alert.occurrence_count > 1
            ? `${alert.occurrence_count} veces`
            : undefined,
        occurredAt: triggeredAt,
        sinceAt: triggeredAt,
        urgencyAt: triggeredAt,
        canScan: false,
        linkedAlertId: alert.id,
        path: "/alerts",
        detailPath: "/alerts",
        details: [
          { label: "Severidad", value: alert.severity },
          { label: "Estado", value: alert.status },
          { label: "Disparada", value: displayDate(alert.triggered_at) },
          { label: "Ocurrencias", value: String(alert.occurrence_count) },
        ],
        raw: alert,
      }),
    );
  });

  return result.sort((left, right) => {
    if (left.impactRank !== right.impactRank) {
      return left.impactRank - right.impactRank;
    }
    const leftTime = left.urgencyAt ?? Number.MAX_SAFE_INTEGER;
    const rightTime = right.urgencyAt ?? Number.MAX_SAFE_INTEGER;
    if (leftTime !== rightTime) return leftTime - rightTime;
    return left.title.localeCompare(right.title);
  });
}

const pathForAuditModule = (module: string) => {
  const normalized = module.toLowerCase();
  if (normalized.includes("monitor")) return "/monitoring";
  if (normalized.includes("api")) return "/api-checks";
  if (normalized.includes("ssl")) return "/ssl";
  if (normalized.includes("dns")) return "/dns";
  if (normalized.includes("domain")) return "/domains";
  if (normalized.includes("incident")) return "/incidents";
  if (normalized.includes("alert")) return "/alerts";
  if (normalized.includes("security")) return "/security-headers";
  if (normalized.includes("probe") || normalized.includes("senti9"))
    return "/senti9";
  return "/audit-logs";
};

export function buildDashboardActivityEvents(
  source: DashboardSourceData,
  auditLogs: AuditLogItem[],
): DashboardActivityEvent[] {
  const events: DashboardActivityEvent[] = [];
  const items = buildDashboardItems(source);

  // Operational readings across ALL modules
  items
    .filter((item) => item.occurredAt != null && item.type !== "alert" && item.type !== "incident")
    .forEach((item) => {
      events.push({
        id: `op:${item.key}`,
        title: item.title,
        changeLabel: item.reason,
        moduleLabel: item.chipLabel,
        occurredAt: item.occurredAt!,
        category: "operations",
        severity: item.severity,
        type: item.type,
        path: item.detailPath,
      });

      // State transitions / problems also belong in "Cambios"
      if (item.severity === "critical" || item.severity === "warning") {
        events.push({
          id: `change:state:${item.key}`,
          title: item.title,
          changeLabel:
            item.severity === "critical"
              ? item.type === "agent"
                ? `se desconectó · ${item.reason}`
                : item.type === "ssl" || item.type === "domain"
                  ? item.reason
                  : `cayó · ${item.reason}`
              : item.reason,
          moduleLabel: item.chipLabel,
          occurredAt: item.sinceAt ?? item.occurredAt!,
          category: "changes",
          severity: item.severity,
          type: item.type,
          path: item.detailPath,
        });
      }
    });

  // Real SSL certificate renewals (issued_at / issuance_history)
  source.ssl.forEach((cert) => {
    const issuedAt = toEpoch(cert.issued_at);
    if (issuedAt != null) {
      events.push({
        id: `change:ssl-issued:${cert.id}`,
        title: cert.domain,
        changeLabel: "certificado emitido / renovado",
        moduleLabel: "SSL",
        occurredAt: issuedAt,
        category: "changes",
        severity: "healthy",
        type: "ssl",
        path: `/ssl?selected=${cert.id}`,
      });
    }
  });

  // Real DNS record value changes
  source.dns.forEach((record) => {
    const changedAt = toEpoch(record.last_change_at);
    if (changedAt != null) {
      events.push({
        id: `change:dns:${record.id}`,
        title: `${record.domain} (${record.record_type})`,
        changeLabel: "valor DNS cambió",
        moduleLabel: "DNS",
        occurredAt: changedAt,
        category: "changes",
        severity: record.matches_expected === false ? "critical" : "warning",
        type: "dns",
        path: `/dns?selected=${record.id}`,
      });
    }
  });

  // Real Domain WHOIS/RDAP registration changes
  source.domains.forEach((domain) => {
    const changedAt = toEpoch(domain.last_change_at);
    if (changedAt != null) {
      const latestField = domain.recent_changes?.[0]?.field_name;
      events.push({
        id: `change:domain:${domain.id}`,
        title: domain.domain,
        changeLabel: latestField
          ? `cambió ${latestField}`
          : "cambio en registro del dominio",
        moduleLabel: "Dominios",
        occurredAt: changedAt,
        category: "changes",
        severity: "warning",
        type: "domain",
        path: `/domains?selected=${domain.id}`,
      });
    }
  });

  // Real Incidents & Alerts
  source.incidents.forEach((incident) => {
    const openedAt = toEpoch(incident.opened_at);
    if (openedAt != null) {
      events.push({
        id: `change:incident:${incident.id}`,
        title: incident.title,
        changeLabel: `incidente ${incident.status}`,
        moduleLabel: "Incidentes",
        occurredAt: openedAt,
        category: "changes",
        severity: incident.priority === "critical" ? "critical" : "warning",
        type: "incident",
        path: "/incidents",
      });
    }
  });

  source.alerts.forEach((alert) => {
    const triggeredAt = toEpoch(alert.triggered_at);
    if (triggeredAt != null) {
      events.push({
        id: `change:alert:${alert.id}`,
        title: alert.title,
        changeLabel: `alerta ${alert.status === "acknowledged" ? "reconocida" : "disparada"}`,
        moduleLabel: "Alertas",
        occurredAt: triggeredAt,
        category: "changes",
        severity: alert.severity === "critical" ? "critical" : "warning",
        type: "alert",
        path: "/alerts",
      });
    }
  });

  // Real Audit logs (configuration changes)
  auditLogs.forEach((log) => {
    const occurredAt = toEpoch(log.timestamp);
    if (occurredAt == null) return;
    events.push({
      id: `audit:${log.id}`,
      title: log.description || log.action || "Cambio registrado",
      changeLabel: log.action ? `${log.module} · ${log.action}` : log.module,
      moduleLabel: "Auditoría",
      occurredAt,
      category: "changes",
      severity: log.result?.toLowerCase() === "failure" ? "warning" : "healthy",
      type: "audit",
      path: pathForAuditModule(log.module || ""),
    });
  });

  return events.sort((left, right) => right.occurredAt - left.occurredAt);
}

export const isAttentionItem = (item: DashboardAttentionItem) =>
  item.severity === "critical" || item.severity === "warning";
