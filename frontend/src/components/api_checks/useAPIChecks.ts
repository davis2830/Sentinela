import { useEffect, useMemo, useState } from "react";
import { Globe, Plug, ShieldAlert, type LucideIcon } from "lucide-react";
import type { APICheckTarget, HTTPMethod } from "../../types/api_checks";
import { hasMeasurement } from "../../utils/healthPresentation";
import type {
  StatusIconShape,
  StatusTone,
} from "../common/connectivity/StatusPill";
import type { TableDensity } from "../common/connectivity/tableTokens";

export type APICheckHealthState =
  | "fail"
  | "rate_limited"
  | "slow"
  | "stale"
  | "pass"
  | "paused"
  | "pending";

export type APICheckSortField =
  | "status"
  | "name"
  | "method"
  | "latency"
  | "last_checked";

export type APICheckGroupBy = "none" | "status" | "method" | "host";
export type APICheckSchemaFilter =
  | "all"
  | "with_schema"
  | "without_schema"
  | "schema_fail";
export type APICheckDensity = TableDensity;

export function buildApiOrdering(
  sortField: APICheckSortField,
  sortAsc: boolean,
): string {
  const prefix = sortAsc ? "" : "-";
  if (sortField === "status") return `${prefix}last_status`;
  if (sortField === "name") return `${prefix}name`;
  if (sortField === "method") return `${prefix}method`;
  if (sortField === "latency") return `${prefix}last_response_time_ms`;
  return `${prefix}last_checked_at`;
}

/**
 * Human-readable failure progress against backend `consecutive_failures` and `alert_after_failures`.
 * Returns "Fallo X de N" before alert threshold is reached, or "X seguidos" once reached.
 */
export function formatAlertFailureProgress(
  target: APICheckTarget,
): { label: string; preAlert: boolean } | null {
  const consecutive = target.consecutive_failures || 0;
  if (consecutive <= 0) return null;
  const required = Math.max(1, target.alert_after_failures ?? 2);
  if (consecutive < required) {
    return { label: `Fallo ${consecutive} de ${required}`, preAlert: true };
  }
  if (consecutive >= 2) {
    return { label: `${consecutive} seguidos`, preAlert: false };
  }
  return null;
}

export interface APICheckStateMeta {
  label: string;
  tone: StatusTone;
  shape: StatusIconShape;
  textClass: string;
  rank: number;
}

export const API_STATE_META: Record<APICheckHealthState, APICheckStateMeta> = {
  fail: {
    label: "Con fallo",
    tone: "danger",
    shape: "error",
    textClass: "text-down",
    rank: 0,
  },
  rate_limited: {
    label: "Limitado",
    tone: "warning",
    shape: "alert",
    textClass: "text-warn",
    rank: 1,
  },
  slow: {
    label: "Lento",
    tone: "warning",
    shape: "alert",
    textClass: "text-warn",
    rank: 2,
  },
  stale: {
    label: "Sin actualizar",
    tone: "warning",
    shape: "clock",
    textClass: "text-warn",
    rank: 3,
  },
  pass: {
    label: "Correcto",
    tone: "success",
    shape: "check",
    textClass: "text-ok",
    rank: 4,
  },
  paused: {
    label: "Pausado",
    tone: "muted",
    shape: "pause",
    textClass: "text-muted",
    rank: 5,
  },
  pending: {
    label: "Pendiente",
    tone: "neutral",
    shape: "clock",
    textClass: "text-muted",
    rank: 6,
  },
};

export const ALL_HTTP_METHODS: HTTPMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
];

/**
 * Returns true when an active, previously-measured endpoint has not run
 * for more than max(3 × check_interval, 120 s) — synced with backend classifier.
 */
export function isAPICheckStale(
  target: APICheckTarget,
  nowMs: number = Date.now(),
): boolean {
  const unified = (
    target as APICheckTarget & { unified_state?: { is_stale?: boolean } }
  ).unified_state;
  if (typeof unified?.is_stale === "boolean") return unified.is_stale;
  if (!target.enabled || !hasMeasurement(target.last_checked_at)) return false;
  const checkedAt = Date.parse(target.last_checked_at as string);
  if (!Number.isFinite(checkedAt)) return false;
  const thresholdSec = Math.max((target.check_interval || 60) * 3, 120);
  return nowMs - checkedAt > thresholdSec * 1000;
}

export function getAPICheckAgeMinutes(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return Math.max(1, Math.floor((nowMs - ts) / 60_000));
}

export interface GlobalMonitoringStaleness {
  isStale: boolean;
  minutesSinceLastRun: number;
  staleCount: number;
  activeMeasuredCount: number;
}

/**
 * Detects when background monitoring has stopped across all active measured endpoints.
 */
export function getGlobalMonitoringStaleness(
  targets: APICheckTarget[],
  nowMs: number = Date.now(),
): GlobalMonitoringStaleness {
  const activeMeasured = targets.filter(
    (t) => t.enabled && hasMeasurement(t.last_checked_at),
  );
  if (activeMeasured.length === 0) {
    return {
      isStale: false,
      minutesSinceLastRun: 0,
      staleCount: 0,
      activeMeasuredCount: 0,
    };
  }
  let staleCount = 0;
  let newestMs = 0;
  for (const t of activeMeasured) {
    if (isAPICheckStale(t, nowMs)) staleCount++;
    const ts = Date.parse(t.last_checked_at as string);
    if (Number.isFinite(ts) && ts > newestMs) newestMs = ts;
  }
  const allStale = staleCount === activeMeasured.length;
  const minutesSinceLastRun =
    newestMs > 0 ? Math.max(1, Math.floor((nowMs - newestMs) / 60_000)) : 0;
  return {
    isStale: allStale && minutesSinceLastRun >= 1,
    minutesSinceLastRun,
    staleCount,
    activeMeasuredCount: activeMeasured.length,
  };
}

/**
 * State of the last recorded execution (ignoring staleness).
 */
export function getAPICheckRawState(
  target: APICheckTarget,
): Exclude<APICheckHealthState, "stale"> {
  if (!target.enabled) return "paused";
  if (!hasMeasurement(target.last_checked_at) || !target.last_status) {
    return "pending";
  }
  const s = target.last_status.toLowerCase();
  if (s === "rate_limited") return "rate_limited";
  if (target.last_http_status === 429 && target.expected_status !== 429) {
    return "rate_limited";
  }
  if (s === "fail" || s === "error" || s === "down") return "fail";
  if (s === "slow" || s === "degraded") return "slow";
  if (s === "pass" || s === "up" || s === "ok") return "pass";
  return "pending";
}

export function getAPICheckHealthState(
  target: APICheckTarget,
  nowMs: number = Date.now(),
): APICheckHealthState {
  const raw = getAPICheckRawState(target);
  if (raw === "paused" || raw === "pending") return raw;
  if (isAPICheckStale(target, nowMs)) return "stale";
  return raw;
}

/**
 * Neutral non-semantic badge for all HTTP methods so GET/DELETE never collide
 * visually with green/red health status pills.
 */
export function getMethodBadgeClass(): string {
  return "bg-bg-dark text-text-muted border-border-base/90";
}

/**
 * Colors latency strictly against its OWN threshold (never inherited from row failure).
 * - > limit: rose
 * - >= 75% of limit: amber
 * - < 75% of limit: neutral main text
 */
export function getLatencyOwnColor(
  latencyMs: number | null | undefined,
  maxLatencyMs: number,
): string {
  if (latencyMs === null || latencyMs === undefined) return "text-text-dim";
  const limit = Math.max(1, maxLatencyMs || 2000);
  if (latencyMs > limit) return "text-down font-semibold";
  if (latencyMs >= limit * 0.75) return "text-warn font-semibold";
  return "text-text-main";
}

export function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

export function extractApiHost(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url.replace(/^https?:\/\//i, "").split("/")[0] || url;
  }
}

export function formatApiInterval(seconds?: number | null): string {
  const sec = seconds || 60;
  if (sec < 60) return `cada ${sec} s`;
  if (sec % 3600 === 0) return `cada ${sec / 3600} h`;
  if (sec % 60 === 0) return `cada ${sec / 60} min`;
  return `cada ${sec} s`;
}

export function formatResultStatusEs(status: string): string {
  const s = (status || "").toLowerCase();
  if (s === "pass" || s === "up" || s === "ok") return "Correcto";
  if (s === "slow") return "Lento";
  if (s === "rate_limited") return "Limitado";
  if (s === "fail") return "Fallo";
  if (s === "error") return "Error";
  return status || "Desconocido";
}

export function hasExpectedSchema(target: APICheckTarget): boolean {
  return Boolean(
    target.expected_schema &&
      typeof target.expected_schema === "object" &&
      Object.keys(target.expected_schema).length > 0,
  );
}

export function getSchemaFieldCount(target: APICheckTarget): number {
  if (!hasExpectedSchema(target)) return 0;
  return Object.keys(target.expected_schema || {}).length;
}

export interface SchemaContractSummary {
  total: number;
  failed: number;
  passed: number;
  valid: boolean | null;
  label: string;
}

export function getSchemaContractSummary(
  target: APICheckTarget,
): SchemaContractSummary | null {
  const total = getSchemaFieldCount(target);
  if (total === 0) return null;
  const failures = target.last_schema_failures || [];
  const valid = target.last_schema_valid ?? null;
  if (valid === true) {
    return {
      total,
      failed: 0,
      passed: total,
      valid: true,
      label: `${total} ${total === 1 ? "campo" : "campos"}`,
    };
  }
  if (valid === false) {
    const failed = Math.min(total, Math.max(1, failures.length));
    const passed = Math.max(0, total - failed);
    return {
      total,
      failed,
      passed,
      valid: false,
      label: `${passed} de ${total}`,
    };
  }
  return {
    total,
    failed: 0,
    passed: 0,
    valid: null,
    label: `${total} ${total === 1 ? "campo" : "campos"}`,
  };
}

/**
 * Full human-readable failure reason (for tooltips and detail drawer).
 */
export function getApiFailureReason(target: APICheckTarget): string | null {
  if (!target.enabled) return null;
  if (target.failure_reason) return target.failure_reason;
  const rawState = getAPICheckRawState(target);
  if (rawState === "pass" || rawState === "paused" || rawState === "pending") {
    return null;
  }
  if (rawState === "rate_limited") return "429 · límite de velocidad";
  if (target.last_http_status === null || target.last_http_status === undefined) {
    return "sin respuesta";
  }
  if (target.last_http_status !== target.expected_status) {
    return `${target.last_http_status} ≠ ${target.expected_status}`;
  }
  if (
    rawState === "slow" &&
    target.last_response_time_ms !== null &&
    target.last_response_time_ms !== undefined
  ) {
    return `${Math.round(target.last_response_time_ms)} ms > ${target.expected_response_time_ms} ms`;
  }
  return null;
}

/**
 * Compact non-truncating reason for table rows (full details stay in tooltip & panel).
 */
export function getShortApiFailureReason(target: APICheckTarget): string | null {
  if (!target.enabled) return null;
  const rawState = getAPICheckRawState(target);
  if (rawState === "pass" || rawState === "paused" || rawState === "pending") {
    return null;
  }
  if (rawState === "rate_limited") return "429";
  if (target.last_http_status === null || target.last_http_status === undefined) {
    return "Sin respuesta";
  }
  if (target.last_http_status !== target.expected_status) {
    return `${target.last_http_status} ≠ ${target.expected_status}`;
  }
  if (target.last_schema_valid === false) {
    return "Contrato";
  }
  const full = (target.failure_reason || "").toLowerCase();
  if (full.includes("schema") || full.includes("contrato") || full.includes("json")) {
    return "Contrato";
  }
  if (full.includes("header") || full.includes("cabecera")) {
    return "Cabeceras";
  }
  if (rawState === "slow") {
    return `> ${target.expected_response_time_ms} ms`;
  }
  return "Error";
}

export function buildSafeCurl(target: APICheckTarget): string {
  let curl = `curl -X ${target.method} "${target.url}"`;
  if (target.request_headers) {
    Object.entries(target.request_headers).forEach(([k, v]) => {
      const redacted = /authorization|cookie|token|api.?key|secret/i.test(k)
        ? "<CREDENCIAL>"
        : v;
      curl += ` \\\n  -H "${k}: ${redacted}"`;
    });
  }
  if (
    target.method !== "GET" &&
    target.method !== "HEAD" &&
    target.request_body &&
    Object.keys(target.request_body).length > 0
  ) {
    curl += ` \\\n  -d '${JSON.stringify(target.request_body)}'`;
  }
  return curl;
}

export interface APICheckGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  targets: APICheckTarget[];
  problemCount: number;
}

export interface APICheckSummaryMetrics {
  total: number;
  failCount: number;
  rateLimitedCount: number;
  slowCount: number;
  staleCount: number;
  passCount: number;
  pausedCount: number;
  pendingCount: number;
  avgLatencyMs: number | null;
}

interface UseAPIChecksArgs {
  targets: APICheckTarget[];
  statusFilter?: string;
  hostFilter: string;
  schemaFilter: APICheckSchemaFilter;
  sortField: APICheckSortField;
  sortAsc: boolean;
  groupBy: APICheckGroupBy;
  serverHosts?: string[];
}

export function useAPIChecks({
  targets,
  statusFilter = "all",
  hostFilter,
  schemaFilter,
  sortField,
  sortAsc,
  groupBy,
  serverHosts,
}: UseAPIChecksArgs) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const globalStaleness = useMemo(
    () => getGlobalMonitoringStaleness(targets, nowMs),
    [targets, nowMs],
  );

  const facets = useMemo(() => {
    const hosts = new Set<string>(serverHosts || []);
    const methods = new Set<HTTPMethod>();
    for (const t of targets) {
      hosts.add(extractApiHost(t.url));
      if (t.method) methods.add(t.method);
    }
    return {
      hosts: Array.from(hosts).sort((a, b) => a.localeCompare(b)),
      methods: Array.from(methods),
    };
  }, [targets, serverHosts]);

  const summary = useMemo<APICheckSummaryMetrics>(() => {
    let failCount = 0;
    let rateLimitedCount = 0;
    let slowCount = 0;
    let staleCount = 0;
    let passCount = 0;
    let pausedCount = 0;
    let pendingCount = 0;
    let latencySum = 0;
    let latencyCount = 0;

    for (const t of targets) {
      const st = getAPICheckHealthState(t, nowMs);
      if (st === "fail") failCount++;
      else if (st === "rate_limited") rateLimitedCount++;
      else if (st === "slow") slowCount++;
      else if (st === "stale") staleCount++;
      else if (st === "pass") passCount++;
      else if (st === "paused") pausedCount++;
      else pendingCount++;

      if (
        t.last_response_time_ms !== null &&
        t.last_response_time_ms !== undefined &&
        t.enabled
      ) {
        latencySum += t.last_response_time_ms;
        latencyCount++;
      }
    }

    return {
      total: targets.length,
      failCount,
      rateLimitedCount,
      slowCount,
      staleCount,
      passCount,
      pausedCount,
      pendingCount,
      avgLatencyMs:
        latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    };
  }, [targets, nowMs]);

  const sortedTargets = useMemo(() => {
    const filtered = targets.filter((t) => {
      if (statusFilter === "stale" && !isAPICheckStale(t, nowMs)) {
        return false;
      }
      if (hostFilter !== "all" && extractApiHost(t.url) !== hostFilter) {
        return false;
      }
      if (schemaFilter === "with_schema" && !hasExpectedSchema(t)) {
        return false;
      }
      if (schemaFilter === "without_schema" && hasExpectedSchema(t)) {
        return false;
      }
      if (schemaFilter === "schema_fail" && t.last_schema_valid !== false) {
        return false;
      }
      return true;
    });

    const dir = sortAsc ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === "status") {
        cmp =
          API_STATE_META[getAPICheckHealthState(a, nowMs)].rank -
          API_STATE_META[getAPICheckHealthState(b, nowMs)].rank;
      } else if (sortField === "name") {
        cmp = a.name.localeCompare(b.name);
      } else if (sortField === "method") {
        cmp = a.method.localeCompare(b.method);
      } else if (sortField === "latency") {
        const la = a.last_response_time_ms ?? Number.MAX_SAFE_INTEGER;
        const lb = b.last_response_time_ms ?? Number.MAX_SAFE_INTEGER;
        cmp = la - lb;
      } else if (sortField === "last_checked") {
        const ta = a.last_checked_at ? new Date(a.last_checked_at).getTime() : 0;
        const tb = b.last_checked_at ? new Date(b.last_checked_at).getTime() : 0;
        cmp = ta - tb;
      }
      if (cmp !== 0) return cmp * dir;
      return a.name.localeCompare(b.name);
    });
  }, [targets, statusFilter, hostFilter, schemaFilter, sortField, sortAsc, nowMs]);

  const groupedTargets = useMemo<APICheckGroup[] | null>(() => {
    if (groupBy === "none") return null;
    const map = new Map<string, APICheckGroup & { order: number }>();

    for (const t of sortedTargets) {
      const state = getAPICheckHealthState(t, nowMs);
      let key: string;
      let label: string;
      let icon: LucideIcon;
      let order = 50;

      if (groupBy === "status") {
        key = state;
        label = API_STATE_META[state].label;
        icon = ShieldAlert;
        order = API_STATE_META[state].rank;
      } else if (groupBy === "method") {
        key = t.method;
        label = `Método ${t.method}`;
        icon = Plug;
        order = Math.max(0, ALL_HTTP_METHODS.indexOf(t.method));
      } else {
        const host = extractApiHost(t.url);
        key = host;
        label = host;
        icon = Globe;
      }

      let group = map.get(key);
      if (!group) {
        group = { key, label, icon, targets: [], problemCount: 0, order };
        map.set(key, group);
      }
      group.targets.push(t);
      if (
        state === "fail" ||
        state === "slow" ||
        state === "rate_limited" ||
        state === "stale"
      ) {
        group.problemCount++;
      }
    }

    return Array.from(map.values())
      .sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        if (a.problemCount > 0 && b.problemCount === 0) return -1;
        if (b.problemCount > 0 && a.problemCount === 0) return 1;
        return a.label.localeCompare(b.label);
      })
      .map((item) => ({
        key: item.key,
        label: item.label,
        icon: item.icon,
        targets: item.targets,
        problemCount: item.problemCount,
      }));
  }, [sortedTargets, groupBy, nowMs]);

  return { facets, summary, globalStaleness, sortedTargets, groupedTargets };
}
