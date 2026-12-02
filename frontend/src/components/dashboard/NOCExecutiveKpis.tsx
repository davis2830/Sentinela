import React from "react";
import { Activity, AlertTriangle, HeartPulse, Shield } from "lucide-react";
import { uptimeTone } from "../../utils/endpointPresentation";
import { dashboardHealthTone } from "../../utils/dashboardHealthTone";

export type PerformanceScope = "all" | "monitoring" | "api";

interface Props {
  healthScore: number | null;
  totalTargets: number;
  healthyTargets: number;
  degradedTargets: number;
  downTargets: number;
  unknownTargets: number;
  availability: number | null;
  operationalPercentage?: number | null;
  p95LatencyMs: number | null;
  p95ByModule?: { uptime: number | null; api: number | null };
  availabilityByModule?: { uptime: number | null; api: number | null };
  scope: PerformanceScope;
  onScopeChange: (scope: PerformanceScope) => void;
  attentionCount: number;
  criticalAttentionCount: number;
  activeIncidentsCount: number;
  telemetryPoints?: {
    uptime: number | null;
    latency: number | null;
    p95_latency?: number | null;
  }[];
  isLoading: boolean;
  period: string;
  onAttention: () => void;
}

const palette = {
  success: "rgb(var(--ok))",
  warning: "rgb(var(--warn))",
  danger: "rgb(var(--down))",
  muted: "rgb(var(--muted))",
  info: "rgb(var(--muted))",
};

const scopeOptions: Array<{ key: PerformanceScope; label: string }> = [
  { key: "all", label: "Todos" },
  { key: "monitoring", label: "Uptime" },
  { key: "api", label: "API" },
];

const sparkline = (
  values: (number | null)[],
  color: string,
  label: string,
) => {
  const measured = values.filter(
    (v): v is number => v != null && Number.isFinite(v),
  );
  if (measured.length < 2) return null;
  const min = Math.min(...measured);
  const span = Math.max(1, Math.max(...measured) - min);
  let drawing = false;
  const path = values
    .map((v, i) => {
      if (v == null || !Number.isFinite(v)) {
        drawing = false;
        return "";
      }
      const point = `${(i * 100) / Math.max(1, values.length - 1)},${17 - ((v - min) * 14) / span}`;
      const command = `${drawing ? "L" : "M"}${point}`;
      drawing = true;
      return command;
    })
    .join(" ");
  return (
    <svg
      className="h-6 w-full"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path d={path} fill="none" stroke={color} strokeWidth="2" />
    </svg>
  );
};

function NOCExecutiveKpis({
  healthScore,
  totalTargets,
  healthyTargets,
  degradedTargets,
  downTargets,
  unknownTargets,
  availability,
  operationalPercentage,
  p95LatencyMs,
  p95ByModule,
  availabilityByModule,
  scope,
  onScopeChange,
  attentionCount,
  criticalAttentionCount,
  activeIncidentsCount,
  telemetryPoints = [],
  isLoading,
  period,
  onAttention,
}: Props) {
  const healthColor = dashboardHealthTone({
    total: totalTargets,
    down: downTargets,
    degraded: degradedTargets,
    unknown: unknownTargets,
    score: healthScore,
    unavailable: isLoading,
  });

  const scopeLabel =
    scope === "all"
      ? "Uptime + API"
      : scope === "monitoring"
        ? "Uptime"
        : "Endpoints API";

  const availabilityTooltip = [
    availability != null
      ? `Respuestas exitosas (incl. degradadas por latencia): ${availability.toFixed(2)}%`
      : "Sin comprobaciones en este período",
    operationalPercentage != null
      ? `Solo saludables dentro del umbral de latencia: ${operationalPercentage.toFixed(2)}%`
      : null,
    availabilityByModule?.uptime != null
      ? `Uptime: ${availabilityByModule.uptime.toFixed(2)}%`
      : null,
    availabilityByModule?.api != null
      ? `API: ${availabilityByModule.api.toFixed(2)}%`
      : null,
    "Referencia SLO: 99,9 % / 99 %",
  ]
    .filter(Boolean)
    .join(" · ");

  const p95Tooltip = [
    "Percentil 95 calculado solo sobre respuestas correctas (excluye fallos HTTP 5xx/timeout).",
    p95ByModule?.uptime != null ? `Uptime p95: ${p95ByModule.uptime} ms` : null,
    p95ByModule?.api != null ? `API p95: ${p95ByModule.api} ms` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const incidentDetail =
    activeIncidentsCount === 0
      ? attentionCount > 0
        ? `${criticalAttentionCount} críticos · Sin incidente asignado`
        : "0 críticos · Sin incidentes"
      : `${criticalAttentionCount} críticos · ${activeIncidentsCount} ${
          activeIncidentsCount === 1 ? "incidente activo" : "incidentes activos"
        }`;

  const availTone = uptimeTone(availability);

  return (
    <section className="dashboard-kpi-strip" data-testid="dashboard-kpis">
      {/* 1. Recursos saludables ahora */}
      <div className="dashboard-kpi-cell">
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span className="flex items-center gap-1.5">
            <HeartPulse size={14} className={healthColor} />
            <span>Saludables</span>
          </span>
          <span className="font-mono text-[10px] text-text-dim">Ahora</span>
        </div>
        <div className="flex items-baseline justify-between gap-3 my-1">
          <strong
            className={`text-[26px] leading-tight font-bold tabular-nums ${healthColor}`}
            data-testid="dashboard-kpi-health-count"
          >
            {isLoading || healthScore == null
              ? "—"
              : `${healthyTargets}/${totalTargets}`}
          </strong>
          <span
            className={`text-xs font-mono font-semibold ${healthColor}`}
            data-testid="dashboard-kpi-health-score"
          >
            {healthScore == null ? "Sin datos" : `${healthScore}%`}
          </span>
        </div>
        <p className="text-[11px] text-text-muted tabular-nums">
          {downTargets} caídos · {degradedTargets} degradados · {unknownTargets} sin datos
        </p>
      </div>

      {/* 2. Disponibilidad con selector visible de ámbito (Todos / Uptime / API) */}
      <div
        className="dashboard-kpi-cell"
        data-tone={availTone}
        title={availabilityTooltip}
      >
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <Shield size={14} className="ui-tone shrink-0" />
            <span className="truncate">Disponibilidad · {period}</span>
          </span>
          <div
            role="group"
            aria-label="Ámbito de disponibilidad y latencia"
            className="inline-flex items-center rounded-md border border-border-base bg-bg-dark p-0.5 text-[10px] shrink-0"
          >
            {scopeOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={scope === opt.key}
                onClick={() => onScopeChange(opt.key)}
                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer !min-h-0 ${
                  scope === opt.key
                    ? "bg-accent-green/15 text-accent-green font-semibold"
                    : "text-text-dim hover:text-text-main"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 my-1">
          <strong className="text-[26px] leading-tight font-bold tabular-nums ui-tone">
            {availability == null ? "Sin datos" : `${availability.toFixed(2)}%`}
          </strong>
          <span className="hidden w-20 shrink-0 sm:block">
            {sparkline(
              telemetryPoints.map((p) => p.uptime),
              palette[availTone],
              "Tendencia de disponibilidad",
            )}
          </span>
        </div>
        <p className="text-[11px] text-text-muted truncate">
          {scopeLabel}
          {operationalPercentage != null &&
          availability != null &&
          Math.abs(availability - operationalPercentage) >= 0.05
            ? ` · ${operationalPercentage.toFixed(1)}% sin lentitud`
            : " · por comprobaciones"}
        </p>
      </div>

      {/* 3. Latencia p95 solo de respuestas correctas */}
      <div className="dashboard-kpi-cell" title={p95Tooltip}>
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span className="flex items-center gap-1.5">
            <Activity size={14} className="text-text-main" />
            <span>Latencia p95 · {period}</span>
          </span>
          <span className="font-mono text-[10px] text-text-dim">
            {scopeLabel}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 my-1">
          <strong className="text-[26px] leading-tight font-bold tabular-nums text-text-main">
            {p95LatencyMs == null ? "Sin datos" : `${Math.round(p95LatencyMs)} ms`}
          </strong>
          <span className="hidden w-20 shrink-0 sm:block">
            {sparkline(
              telemetryPoints.map((p) => p.p95_latency ?? p.latency),
              "rgb(var(--muted))",
              "Tendencia de latencia p95",
            )}
          </span>
        </div>
        <p className="text-[11px] text-text-muted truncate">
          Solo respuestas correctas
          {scope === "all" &&
          (p95ByModule?.uptime != null || p95ByModule?.api != null)
            ? ` · ${[
                p95ByModule?.uptime != null
                  ? `Uptime ${p95ByModule.uptime} ms`
                  : null,
                p95ByModule?.api != null ? `API ${p95ByModule.api} ms` : null,
              ]
                .filter(Boolean)
                .join(" / ")}`
            : ""}
        </p>
      </div>

      {/* 4. Pendientes de atención */}
      <button
        type="button"
        className="dashboard-kpi-cell text-left hover:bg-bg-card-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-green cursor-pointer"
        onClick={onAttention}
        aria-label="Ver pendientes de atención"
      >
        <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span className="flex items-center gap-1.5">
            <AlertTriangle
              size={14}
              className={
                criticalAttentionCount
                  ? "text-down"
                  : attentionCount
                    ? "text-warn"
                    : "text-ok"
              }
            />
            <span>Pendientes</span>
          </span>
          <span className="font-mono text-[10px] text-text-dim">Ahora</span>
        </div>
        <div className="flex items-baseline justify-between gap-3 my-1">
          <strong
            className={`text-[26px] leading-tight font-bold tabular-nums ${
              criticalAttentionCount
                ? "text-down"
                : attentionCount
                  ? "text-warn"
                  : "text-ok"
            }`}
          >
            {attentionCount}
          </strong>
          {attentionCount > 0 && activeIncidentsCount === 0 && (
            <span className="text-[11px] font-medium text-warn">
              Sin incidente
            </span>
          )}
        </div>
        <p className="text-[11px] text-text-muted truncate">{incidentDetail}</p>
      </button>
    </section>
  );
}

export default React.memo(NOCExecutiveKpis);
