import type { IncidentPriority, IncidentStatus } from "../../types/incidents";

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
