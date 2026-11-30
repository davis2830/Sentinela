import { useMemo } from "react";
import type {
  DirectiveInfo,
  SecurityGrade,
  SecurityHeaderRecentResult,
  SecurityHeaderTarget,
} from "../../types/security_headers";
import type {
  StatusIconShape,
  StatusTone,
} from "../common/connectivity/StatusPill";
import type { TableDensity } from "../common/connectivity/tableTokens";

export type SecurityHeaderHealthState =
  | "critical"
  | "warning"
  | "healthy"
  | "unmeasured"
  | "paused";

export type SecurityHeaderSortField =
  | "status"
  | "name"
  | "score"
  | "latency"
  | "checked";

export type SecurityHeaderGroupBy = "none" | "grade" | "host";
export type SecurityHeaderLeakFilter = "all" | "with_leaks" | "clean";
export type SecurityHeaderProtectionFilter =
  | "all"
  | "missing_hsts"
  | "missing_csp"
  | "missing_xfo";
export type SecurityHeaderDensity = TableDensity;

export interface StandardHeaderSpec {
  key: string;
  shortCode: string;
  name: string;
  weight: number;
  optional: boolean;
  description: string;
}

/**
 * Mirrors backend `security_headers/services.py` SECURITY_HEADERS 1:1.
 * Core 6 headers sum to 100 pts; COOP and CORP are optional recommendations (0 penalty).
 */
export const STANDARD_SECURITY_HEADERS: readonly StandardHeaderSpec[] = [
  {
    key: "content-security-policy",
    shortCode: "CSP",
    name: "Content-Security-Policy",
    weight: 30,
    optional: false,
    description:
      "Previene XSS, inyección de datos y clickjacking restringiendo los orígenes de contenido.",
  },
  {
    key: "strict-transport-security",
    shortCode: "HSTS",
    name: "Strict-Transport-Security (HSTS)",
    weight: 25,
    optional: false,
    description:
      "Fuerza conexiones HTTPS seguras y protege contra ataques de degradación SSL/TLS.",
  },
  {
    key: "x-frame-options",
    shortCode: "XFO",
    name: "X-Frame-Options",
    weight: 15,
    optional: false,
    description:
      "Protege contra Clickjacking evitando que el sitio sea embebido en iframes (o usa CSP frame-ancestors).",
  },
  {
    key: "x-content-type-options",
    shortCode: "XCTO",
    name: "X-Content-Type-Options",
    weight: 10,
    optional: false,
    description:
      "Previene el MIME-sniffing obligando al navegador a respetar el Content-Type declarado.",
  },
  {
    key: "referrer-policy",
    shortCode: "RP",
    name: "Referrer-Policy",
    weight: 10,
    optional: false,
    description:
      "Controla cuánta información de referencia (URL previa) se transmite en peticiones salientes.",
  },
  {
    key: "permissions-policy",
    shortCode: "PP",
    name: "Permissions-Policy",
    weight: 10,
    optional: false,
    description:
      "Restringe el acceso del navegador a características sensibles de hardware (cámara, micrófono, geolocalización).",
  },
  {
    key: "cross-origin-opener-policy",
    shortCode: "COOP",
    name: "Cross-Origin-Opener-Policy (COOP)",
    weight: 0,
    optional: true,
    description:
      "Opcional: aísla el contexto de navegación impidiendo accesos no autorizados entre ventanas de distinto origen.",
  },
  {
    key: "cross-origin-resource-policy",
    shortCode: "CORP",
    name: "Cross-Origin-Resource-Policy (CORP)",
    weight: 0,
    optional: true,
    description:
      "Opcional: bloquea lecturas no autorizadas de recursos estáticos desde otros dominios.",
  },
] as const;

export const CORE_SECURITY_HEADERS = STANDARD_SECURITY_HEADERS.filter(
  (h) => !h.optional,
);

export function calculateSecurityGrade(
  score: number | null,
): SecurityGrade | null {
  if (score === null || score === undefined) return null;
  if (score >= 95) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 50) return "D";
  return "F";
}

export function getGradeScaleClasses(grade: string | null): {
  pill: string;
  text: string;
} {
  const g = (grade || "").toUpperCase();
  if (g === "A+" || g === "A" || g === "B") {
    return {
      pill: "bg-emerald-500/12 border-emerald-500/35 text-emerald-400",
      text: "text-emerald-400",
    };
  }
  if (g === "C" || g === "D") {
    return {
      pill: "bg-amber-500/12 border-amber-500/35 text-amber-300",
      text: "text-amber-300",
    };
  }
  if (g === "F") {
    return {
      pill: "bg-rose-500/12 border-rose-500/35 text-rose-400",
      text: "text-rose-400",
    };
  }
  return {
    pill: "bg-bg-dark border-border-base text-text-dim",
    text: "text-text-dim",
  };
}

export function getSecurityHeaderHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase() || url.toLowerCase();
  } catch {
    return (
      url
        .replace(/^https?:\/\//i, "")
        .split("/")[0]
        .toLowerCase() || url.toLowerCase()
    );
  }
}

export function getSecurityHeaderDisplayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.host.toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, "");
    return path ? `${host}${path}${parsed.search}` : host;
  } catch {
    return url.replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase() || url;
  }
}

/**
 * Avoids repeating identical name + URL (e.g. "Servixcloud.gctechops.com" twice)
 * and normalizes hostnames to lowercase.
 */
export function getNormalizedSiteIdentity(target: SecurityHeaderTarget): {
  primary: string;
  secondary: string | null;
} {
  const displayUrl = getSecurityHeaderDisplayUrl(target.url);
  const host = getSecurityHeaderHost(target.url);
  const rawName = (target.name || "").trim();
  const normName = rawName
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

  if (!rawName || normName === displayUrl.toLowerCase() || normName === host) {
    return { primary: displayUrl, secondary: null };
  }
  return { primary: rawName, secondary: displayUrl };
}

export function formatSecurityCadence(seconds?: number | null): string {
  const sec = seconds || 3600;
  if (sec >= 3600 && sec % 3600 === 0) return `cada ${sec / 3600} h`;
  if (sec >= 60 && sec % 60 === 0) return `cada ${sec / 60} min`;
  return `cada ${sec} s`;
}

export function getSecurityHeaderHealthState(
  target: SecurityHeaderTarget,
): SecurityHeaderHealthState {
  if (!target.enabled) return "paused";
  const unified = (
    target as SecurityHeaderTarget & {
      unified_state?: { state?: string; is_stale?: boolean };
    }
  ).unified_state;
  if (unified?.state === "no_data") return "unmeasured";
  if (unified?.state === "down") return "critical";
  if (!target.last_checked_at) {
    return "unmeasured";
  }
  // Connection/timeout failure -> critical (down); grade F (<50) -> warning (degraded, amber)
  if (target.last_error_message || target.last_score === null) return "critical";
  const threshold = target.score_target ?? 70;
  if (target.last_score < threshold || target.info_leak_detected) {
    return "warning";
  }
  return "healthy";
}

/**
 * Exact per-header status synchronized with backend latest SecurityHeaderResult.
 */
export function getTargetHeaderStatuses(
  target: SecurityHeaderTarget,
): Record<string, DirectiveInfo["status"]> {
  if (
    target.header_statuses &&
    Object.keys(target.header_statuses).length > 0
  ) {
    return target.header_statuses;
  }
  return {
    "content-security-policy": target.has_csp ? "optimal" : "missing",
    "strict-transport-security": target.has_hsts ? "optimal" : "missing",
    "x-frame-options": target.has_xfo ? "optimal" : "missing",
  };
}

export function getCoreHeadersCoverage(target: SecurityHeaderTarget): {
  present: number;
  total: number;
  missing: number;
  chips: {
    key: string;
    shortCode: string;
    name: string;
    status: DirectiveInfo["status"];
  }[];
  extraCount: number;
} {
  const statuses = getTargetHeaderStatuses(target);
  const allCore = CORE_SECURITY_HEADERS.map((h) => ({
    key: h.key,
    shortCode: h.shortCode,
    name: h.name,
    status: (statuses[h.key] || "missing") as DirectiveInfo["status"],
    weight: h.weight,
  }));

  const present = allCore.filter(
    (h) => h.status === "optimal" || h.status === "warning",
  ).length;
  const missing = allCore.length - present;

  // Sort chips by urgency so problems jump out first: missing/danger/invalid -> warning -> optimal
  const rank = (s: DirectiveInfo["status"]) => {
    if (s === "missing" || s === "danger" || s === "invalid") return 0;
    if (s === "warning") return 1;
    return 2;
  };
  const ordered = [...allCore].sort((a, b) => {
    const r = rank(a.status) - rank(b.status);
    if (r !== 0) return r;
    return b.weight - a.weight;
  });

  const visible = ordered.slice(0, 3);
  return {
    present,
    total: allCore.length,
    missing,
    chips: visible,
    extraCount: Math.max(0, ordered.length - visible.length),
  };
}

export function getSecurityHeaderIssueLabel(
  target: SecurityHeaderTarget,
): string | null {
  if (!target.enabled || !target.last_checked_at) return null;
  if (target.last_error_message) {
    const low = target.last_error_message.toLowerCase();
    if (low.includes("timeout")) return "Sin respuesta · tiempo agotado";
    if (
      low.includes("connection") ||
      low.includes("resolve") ||
      low.includes("dns")
    ) {
      return "Sin respuesta · error de conexión";
    }
    return "Error al auditar sitio";
  }
  const threshold = target.score_target ?? 70;
  const { missing } = getCoreHeadersCoverage(target);
  if (target.last_score !== null && target.last_score < 50) {
    return missing > 0
      ? `${missing} ${missing === 1 ? "cabecera crítica ausente" : "cabeceras críticas ausentes"}`
      : `Puntuación baja (${target.last_score}/100)`;
  }
  if (target.info_leak_detected) {
    const exposed =
      target.server_header || target.powered_by_header || "cabecera de stack";
    return `Expone ${exposed}`;
  }
  if (target.last_score !== null && target.last_score < threshold) {
    return missing > 0
      ? `Faltan ${missing} ${missing === 1 ? "cabecera" : "cabeceras"}`
      : `Bajo meta (${target.last_score}/${threshold})`;
  }
  return null;
}

/**
 * Compact non-truncating reason for table rows.
 */
export function getShortSecurityIssueLabel(
  target: SecurityHeaderTarget,
): string | null {
  if (!target.enabled || !target.last_checked_at) return null;
  if (target.last_error_message) return "Sin respuesta";
  const threshold = target.score_target ?? 70;
  const { missing } = getCoreHeadersCoverage(target);
  if (target.last_score !== null && target.last_score < threshold) {
    if (missing > 0) {
      return `${missing} ${missing === 1 ? "ausente" : "ausentes"}`;
    }
    return `Meta ${threshold}`;
  }
  if (target.info_leak_detected) return "Fuga";
  return null;
}

export interface ScoreTrendSummary {
  direction: "up" | "down" | "flat" | "none";
  delta: number;
  label: string;
  tooltip: string;
}

export function getSecurityScoreTrend(
  recentResults?: SecurityHeaderRecentResult[],
): ScoreTrendSummary {
  const valid = (recentResults || []).filter((r) => !r.error_message);
  if (valid.length === 0) {
    return {
      direction: "none",
      delta: 0,
      label: "—",
      tooltip: "Sin historial suficiente",
    };
  }
  if (valid.length === 1) {
    return {
      direction: "flat",
      delta: 0,
      label: "1.ª auditoría",
      tooltip: `Primera auditoría: ${valid[0].score}/100`,
    };
  }

  const oldest = valid[0];
  const latest = valid[valid.length - 1];
  const delta = Math.round((latest.score - oldest.score) * 10) / 10;

  // Duration spanned by recent valid checks
  const spanLabel = (() => {
    if (!oldest.checked_at || !latest.checked_at) return "";
    const diffMs = Math.max(
      0,
      Date.parse(latest.checked_at) - Date.parse(oldest.checked_at),
    );
    const hours = Math.floor(diffMs / 3_600_000);
    if (hours >= 24) return ` ${Math.floor(hours / 24)} d`;
    if (hours >= 1) return ` ${hours} h`;
    const mins = Math.max(1, Math.floor(diffMs / 60_000));
    return ` ${mins} min`;
  })();

  if (delta > 0) {
    return {
      direction: "up",
      delta,
      label: `+${delta}`,
      tooltip: `Subió ${delta} pts (${oldest.score} → ${latest.score}) en las últimas ${valid.length} auditorías`,
    };
  }
  if (delta < 0) {
    return {
      direction: "down",
      delta,
      label: `${delta}`,
      tooltip: `Bajó ${Math.abs(delta)} pts (${oldest.score} → ${latest.score}) en las últimas ${valid.length} auditorías`,
    };
  }
  return {
    direction: "flat",
    delta: 0,
    label: spanLabel ? `Sin cambios ·${spanLabel}` : "Sin cambios",
    tooltip: `Sin cambios (${latest.score}/100) durante las últimas ${valid.length} auditorías`,
  };
}

export function getSecurityLatencyColorClass(
  ms: number | null | undefined,
): string {
  if (ms === null || ms === undefined) return "text-text-dim";
  if (ms > 1500) return "text-rose-400 font-semibold";
  if (ms > 800) return "text-amber-300";
  return "text-text-main";
}

export const SECURITY_STATE_META: Record<
  SecurityHeaderHealthState,
  {
    label: string;
    tone: StatusTone;
    shape: StatusIconShape;
    iconClassName: string;
  }
> = {
  critical: {
    label: "Crítico",
    tone: "danger",
    shape: "error",
    iconClassName: "text-rose-400",
  },
  warning: {
    label: "Advertencia",
    tone: "warning",
    shape: "alert",
    iconClassName: "text-amber-400",
  },
  healthy: {
    label: "Saludable",
    tone: "success",
    shape: "check",
    iconClassName: "text-emerald-400",
  },
  unmeasured: {
    label: "Sin medir",
    tone: "muted",
    shape: "clock",
    iconClassName: "text-slate-400",
  },
  paused: {
    label: "Pausado",
    tone: "muted",
    shape: "pause",
    iconClassName: "text-slate-400",
  },
};

const STATE_PRIORITY: Record<SecurityHeaderHealthState, number> = {
  critical: 0,
  warning: 1,
  unmeasured: 2,
  healthy: 3,
  paused: 4,
};

export interface SecurityHeaderSummary {
  total: number;
  criticalCount: number;
  warningCount: number;
  healthyCount: number;
  unmeasuredCount: number;
  pausedCount: number;
  leaksCount: number;
  avgScore: number | null;
}

export interface SecurityHeaderGroup {
  key: string;
  label: string;
  targets: SecurityHeaderTarget[];
  problemCount: number;
}

export function useSecurityHeaders({
  targets,
  leakFilter,
  protectionFilter,
  hostFilter,
  sortField,
  sortAsc,
  groupBy,
}: {
  targets: SecurityHeaderTarget[];
  leakFilter: SecurityHeaderLeakFilter;
  protectionFilter: SecurityHeaderProtectionFilter;
  hostFilter: string;
  sortField: SecurityHeaderSortField;
  sortAsc: boolean;
  groupBy: SecurityHeaderGroupBy;
}) {
  const facets = useMemo(() => {
    const hosts = Array.from(
      new Set(targets.map((t) => getSecurityHeaderHost(t.url))),
    ).sort();
    return { hosts };
  }, [targets]);

  const summary = useMemo<SecurityHeaderSummary>(() => {
    let criticalCount = 0;
    let warningCount = 0;
    let healthyCount = 0;
    let unmeasuredCount = 0;
    let pausedCount = 0;
    let leaksCount = 0;
    let scoreSum = 0;
    let scoreCount = 0;

    for (const t of targets) {
      const state = getSecurityHeaderHealthState(t);
      if (state === "critical") criticalCount++;
      else if (state === "warning") warningCount++;
      else if (state === "healthy") healthyCount++;
      else if (state === "unmeasured") unmeasuredCount++;
      else pausedCount++;

      if (t.enabled && t.last_checked_at && t.info_leak_detected) {
        leaksCount++;
      }
      if (
        t.enabled &&
        t.last_checked_at &&
        t.last_score !== null &&
        !t.last_error_message
      ) {
        scoreSum += t.last_score;
        scoreCount++;
      }
    }

    return {
      total: targets.length,
      criticalCount,
      warningCount,
      healthyCount,
      unmeasuredCount,
      pausedCount,
      leaksCount,
      avgScore: scoreCount > 0 ? Math.round(scoreSum / scoreCount) : null,
    };
  }, [targets]);

  const sortedTargets = useMemo(() => {
    const filtered = targets.filter((t) => {
      if (leakFilter === "with_leaks" && !t.info_leak_detected) return false;
      if (
        leakFilter === "clean" &&
        (t.info_leak_detected || !t.last_checked_at)
      ) {
        return false;
      }
      if (
        protectionFilter === "missing_hsts" &&
        (t.has_hsts || !t.last_checked_at)
      ) {
        return false;
      }
      if (
        protectionFilter === "missing_csp" &&
        (t.has_csp || !t.last_checked_at)
      ) {
        return false;
      }
      if (
        protectionFilter === "missing_xfo" &&
        (t.has_xfo || !t.last_checked_at)
      ) {
        return false;
      }
      if (hostFilter !== "all" && getSecurityHeaderHost(t.url) !== hostFilter) {
        return false;
      }
      return true;
    });

    const dir = sortAsc ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === "status") {
        const diff =
          STATE_PRIORITY[getSecurityHeaderHealthState(a)] -
          STATE_PRIORITY[getSecurityHeaderHealthState(b)];
        if (diff !== 0) return diff * dir;
        const sa = a.last_score ?? -1;
        const sb = b.last_score ?? -1;
        if (sa !== sb) return (sa - sb) * dir;
        return a.name.localeCompare(b.name);
      }
      if (sortField === "name") {
        return a.name.localeCompare(b.name) * dir;
      }
      if (sortField === "score") {
        const sa = a.last_score ?? -1;
        const sb = b.last_score ?? -1;
        return (sa - sb) * dir;
      }
      if (sortField === "latency") {
        const la = a.last_response_time_ms ?? Number.MAX_SAFE_INTEGER;
        const lb = b.last_response_time_ms ?? Number.MAX_SAFE_INTEGER;
        return (la - lb) * dir;
      }
      if (sortField === "checked") {
        const ta = a.last_checked_at ? Date.parse(a.last_checked_at) : 0;
        const tb = b.last_checked_at ? Date.parse(b.last_checked_at) : 0;
        return (tb - ta) * dir;
      }
      return 0;
    });
  }, [targets, leakFilter, protectionFilter, hostFilter, sortField, sortAsc]);

  const groupedTargets = useMemo<SecurityHeaderGroup[] | null>(() => {
    if (groupBy === "none") return null;
    const map = new Map<string, SecurityHeaderGroup>();
    for (const t of sortedTargets) {
      const state = getSecurityHeaderHealthState(t);
      let key: string;
      let label: string;
      if (groupBy === "grade") {
        const grade = t.last_grade || calculateSecurityGrade(t.last_score);
        key = !t.enabled
          ? "__paused__"
          : t.last_error_message
            ? "__error__"
            : grade || "__none__";
        label = !t.enabled
          ? "Pausados"
          : t.last_error_message
            ? "Error de conexión"
            : grade
              ? `Calificación ${grade}`
              : "Sin evaluar";
      } else {
        key = getSecurityHeaderHost(t.url);
        label = key;
      }

      let grp = map.get(key);
      if (!grp) {
        grp = { key, label, targets: [], problemCount: 0 };
        map.set(key, grp);
      }
      grp.targets.push(t);
      if (state === "critical" || state === "warning") {
        grp.problemCount++;
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.problemCount > 0 && b.problemCount === 0) return -1;
      if (b.problemCount > 0 && a.problemCount === 0) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [sortedTargets, groupBy]);

  return { facets, summary, sortedTargets, groupedTargets };
}
