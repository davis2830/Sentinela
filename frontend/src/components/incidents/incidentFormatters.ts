import type { IncidentPriority, IncidentStatus } from "../../types/incidents";
export {
  formatExactDate,
  formatExactTime,
  formatUserDateTime,
  formatUserTime,
  formatUtcDateTime,
  resolveUserTimeZone,
} from "../common/connectivity/RelativeTime";

/** Canonical compact UTC date-time ("6 dic, 02:15 UTC"); omits year when current year. */
export function formatIncidentUtcDateTime(
  value: string | null | undefined,
  options?: { includeYear?: boolean },
): string {
  if (!value) return "Sin registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  const isCurrentYear = date.getUTCFullYear() === new Date().getUTCFullYear();
  const showYear = options?.includeYear ?? !isCurrentYear;
  const core = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    ...(showYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${core.replace(/\.$/, "")} UTC`;
}

/** Compact UTC clock ("02:15 UTC"). */
export function formatIncidentUtcTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const hhmm = new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${hhmm} UTC`;
}

/** Bare UTC HH:mm ("02:15") for contexts already labeled UTC (e.g. stepper, Plan vs real). */
export function formatIncidentUtcClock(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
}

/** Short UTC date ("7 dic") for day-header context. */
export function formatIncidentUtcDay(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(date)
    .replace(/\.$/, "");
}

/** True when two ISO timestamps fall on the same UTC calendar date. */
export function isSameUtcDay(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return false;
  return (
    da.getUTCFullYear() === db.getUTCFullYear() &&
    da.getUTCMonth() === db.getUTCMonth() &&
    da.getUTCDate() === db.getUTCDate()
  );
}

/** Exact UTC timestamp always including year ("6 dic 2026, 02:15 UTC") for tooltips. */
export function formatIncidentExactUtc(value: string | null | undefined): string {
  return formatIncidentUtcDateTime(value, { includeYear: true });
}

/** Clean historical/English incident titles at display time without mutating DB records. */
export function formatIncidentDisplayTitle(rawTitle: string | null | undefined): string {
  let text = (rawTitle || "").trim();
  if (!text) return "Incidente sin título";

  // Strip redundant prefixes & noisy tags
  text = text.replace(/^Incidente:\s*/i, "").trim();
  text = text.replace(/^Alerta:\s*/i, "").trim();
  text = text.replace(/^\[FLAPPING\]\s*/i, "").trim();

  // Translate legacy English system alert titles into clean Spanish templates
  const replacements: [RegExp, string][] = [
    [/^Target is down:\s*/i, "Sitio caído · "],
    [/^API check failed:\s*/i, "Fallo de API · "],
    [/^Slow response time:\s*/i, "Latencia alta · "],
    [/^Guardián Senti9 desconectado:\s*/i, "Guardián desconectado · "],
    [/^SSL certificate expiring:\s*/i, "Certificado SSL por vencer · "],
    [/^SSL certificate invalid:\s*/i, "Certificado SSL inválido · "],
    [/^DNS record changed:\s*/i, "Cambio DNS · "],
  ];
  for (const [pattern, replacement] of replacements) {
    if (pattern.test(text)) {
      text = text.replace(pattern, replacement);
      break;
    }
  }
  return text;
}

/** Human-readable compact Spanish duration ("9 d 1 h", "2 h 15 min", "12 min"). */
export function formatIncidentDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
    return "—";
  }
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours} h ${remMins} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} d ${remHours} h` : `${days} d`;
}

export const PRIORITY_LABELS: Record<IncidentPriority, string> = {
  critical: "Crítica (P1)",
  high: "Alta (P2)",
  medium: "Media (P3)",
  low: "Baja (P4)",
};

export const STATUS_LABELS: Record<IncidentStatus, string> = {
  open: "Abierto",
  investigating: "Investigando",
  identified: "Identificado",
  mitigated: "Mitigado",
  resolved: "Resuelto",
  closed: "Cerrado",
};

export const NEXT_STATUS_MAP: Record<IncidentStatus, IncidentStatus | null> = {
  open: "investigating",
  investigating: "identified",
  identified: "mitigated",
  mitigated: "resolved",
  resolved: "closed",
  closed: null,
};

export interface ConnectivityModuleOption {
  value: string;
  label: string;
  route: string | null;
  apiPath: string | null;
}

export const CONNECTIVITY_MODULES: ConnectivityModuleOption[] = [
  { value: "monitoring", label: "Uptime y latencia", route: "/monitoring", apiPath: "monitoring/" },
  { value: "api_check", label: "Endpoints API", route: "/api-checks", apiPath: "api-checks/" },
  { value: "ssl", label: "Certificados SSL", route: "/ssl", apiPath: "ssl-certificates/" },
  { value: "dns", label: "Registros DNS", route: "/dns", apiPath: "dns-records/" },
  { value: "domain", label: "Dominios", route: "/domains", apiPath: "domains/" },
  { value: "security_headers", label: "Cabeceras de seguridad", route: "/security-headers", apiPath: "security-headers/" },
  { value: "agent_probe", label: "Guardianes Senti9", route: "/senti9", apiPath: "agent-probes/" },
  { value: "other", label: "Infraestructura general", route: null, apiPath: null },
];

export function getModuleLabel(targetType?: string): string {
  const found = CONNECTIVITY_MODULES.find((m) => m.value === targetType);
  return found ? found.label : "Infraestructura general";
}

export function getModuleRouteWithTarget(targetType?: string, targetId?: string | null): string | null {
  if (targetType === "monitoring" && targetId) {
    return `/monitoring/${targetId}`;
  }
  const found = CONNECTIVITY_MODULES.find((m) => m.value === targetType);
  return found?.route ?? null;
}
