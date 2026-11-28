import { ArrowDown, ArrowUp, Info } from "lucide-react";
import type {
  DashboardKpis,
  DashboardRange,
  StoppedGap,
} from "../../types/dashboard";
import { formatUtcHhMm } from "./DashboardCharts";

const RANGE_LABELS: Record<DashboardRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

interface DashboardKpiStripProps {
  kpis: DashboardKpis;
  range: DashboardRange;
  primaryStoppedGap?: StoppedGap | null;
}

export default function DashboardKpiStrip({
  kpis,
  range,
  primaryStoppedGap,
}: DashboardKpiStripProps) {
  const rangeLabel = RANGE_LABELS[range];
  const lowSample = kpis.latency_n > 0 && kpis.latency_n < 30;

  const p95Tooltip = [
    "Solo respuestas correctas de Uptime y Endpoints API (los errores no alteran el percentil).",
    kpis.p95_by_module.uptime != null
      ? `Uptime: p95 ${Math.round(kpis.p95_by_module.uptime)} ms`
      : null,
    kpis.p95_by_module.api != null
      ? `API: p95 ${Math.round(kpis.p95_by_module.api)} ms`
      : null,
    kpis.p95_prev_ms != null
      ? `Periodo anterior: ${Math.round(kpis.p95_prev_ms)} ms`
      : "Sin datos del periodo anterior para comparar.",
  ]
    .filter(Boolean)
    .join("\n");

  const stoppedSpan = primaryStoppedGap
    ? `monitoreo detenido de ${formatUtcHhMm(primaryStoppedGap.from_ts)} a ${formatUtcHhMm(primaryStoppedGap.to_ts)} UTC`
    : null;

  const availTooltip = [
    "Solo Uptime y Endpoints API, ponderado por tiempo de cobertura real y excluyendo mantenimiento.",
    "Cobertura >= 95 %: valor completo · 50–95 %: parcial · < 50 %: datos insuficientes.",
    stoppedSpan ? `Hueco detectado: ${stoppedSpan}.` : null,
  ]
    .filter(Boolean)
    .join("\n");

  // Subtle 2px top accent bar per KPI; primary numbers stay crisp white so red retains weight
  const healthBarColor =
    kpis.total === 0
      ? "bg-border-base"
      : kpis.down > 0
        ? "bg-rose-500/80"
        : kpis.degraded > 0
          ? "bg-amber-400/80"
          : "bg-emerald-500/70";

  const availStatus = kpis.availability_status;
  const availBarColor =
    availStatus === "none" || availStatus === "insufficient"
      ? "bg-slate-500/50"
      : kpis.availability !== null && kpis.availability < 95
        ? "bg-rose-500/80"
        : kpis.availability !== null && kpis.availability < 99.5
          ? "bg-amber-400/80"
          : "bg-emerald-500/70";

  const pendingBarColor =
    kpis.pending === 0
      ? "bg-emerald-500/70"
      : kpis.down > 0
        ? "bg-rose-500/80"
        : "bg-amber-400/80";

  return (
    <section
      aria-label="Indicadores principales"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
    >
      {/* 1. Salud · Ahora */}
      <div className="relative rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1 overflow-hidden">
        <div className={`absolute inset-x-0 top-0 h-[2px] ${healthBarColor}`} />
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="font-medium text-text-muted">Salud</span>
          <span className="font-mono">Ahora</span>
        </div>
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
          {kpis.total > 0 ? (
            <>
              <span className="text-2xl font-bold text-text-main">
                {kpis.healthy}/{kpis.total}
              </span>
              <span className="text-xs font-sans text-text-muted">
                saludables
              </span>
            </>
          ) : (
            <span className="text-2xl font-bold text-text-dim">—</span>
          )}
        </div>
        <p className="text-[11px] text-text-dim truncate flex items-center gap-1.5 flex-wrap">
          {kpis.total === 0 ? (
            <span>Sin recursos activos</span>
          ) : kpis.down === 0 && kpis.degraded === 0 && kpis.no_data === 0 ? (
            <span className="text-emerald-400/90">Todos los recursos en verde</span>
          ) : (
            <>
              {kpis.down > 0 && (
                <span className="text-rose-400 font-medium">
                  {kpis.down} {kpis.down === 1 ? "caído" : "caídos"}
                </span>
              )}
              {kpis.down > 0 && (kpis.degraded > 0 || kpis.no_data > 0) && (
                <span>·</span>
              )}
              {kpis.degraded > 0 && (
                <span className="text-amber-400 font-medium">
                  {kpis.degraded}{" "}
                  {kpis.degraded === 1 ? "degradado" : "degradados"}
                </span>
              )}
              {kpis.degraded > 0 && kpis.no_data > 0 && <span>·</span>}
              {kpis.no_data > 0 && <span>{kpis.no_data} sin datos</span>}
            </>
          )}
        </p>
      </div>

      {/* 2. Disponibilidad · {range} (coverage tiers: >=95%, 50-95% parcial, <50% insuficiente) */}
      <div
        className="relative rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1 overflow-hidden"
        title={availTooltip}
      >
        <div className={`absolute inset-x-0 top-0 h-[2px] ${availBarColor}`} />
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="inline-flex items-center gap-1 font-medium text-text-muted">
            <span>Disponibilidad</span>
            <Info size={11} className="opacity-70" />
          </span>
          <span className="font-mono">{rangeLabel}</span>
        </div>
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          {availStatus === "ok" || availStatus === "partial" ? (
            <>
              <span className="text-2xl font-bold text-text-main">
                {kpis.availability !== null
                  ? `${kpis.availability.toFixed(2)} %`
                  : "—"}
              </span>
              {availStatus === "partial" && (
                <span className="text-[10px] font-sans font-medium px-1.5 py-px rounded border border-amber-500/35 bg-amber-500/10 text-amber-300">
                  parcial
                </span>
              )}
            </>
          ) : (
            <span className="text-2xl font-bold text-text-dim">—</span>
          )}
        </div>
        <p className="text-[11px] text-text-dim truncate" title={stoppedSpan ?? undefined}>
          {availStatus === "none" ? (
            "Sin checks de Uptime/API en el periodo"
          ) : availStatus === "insufficient" ? (
            stoppedSpan ? (
              <span className="text-amber-300/90">
                datos insuficientes · {stoppedSpan}
              </span>
            ) : (
              <span>
                datos insuficientes · cobertura{" "}
                {kpis.coverage_pct !== null ? Math.round(kpis.coverage_pct) : 0} %
              </span>
            )
          ) : availStatus === "partial" ? (
            stoppedSpan ? (
              <span>
                cobertura {Math.round(kpis.coverage_pct ?? 0)} % · {stoppedSpan}
              </span>
            ) : (
              <span>
                cobertura {Math.round(kpis.coverage_pct ?? 0)} % ·{" "}
                {Math.round(kpis.downtime_min)} min caídos
              </span>
            )
          ) : kpis.downtime_min > 0 ? (
            <span>
              <span className="text-rose-400 font-medium">
                {Math.round(kpis.downtime_min)} min caídos
              </span>{" "}
              ({kpis.downtime_resources}{" "}
              {kpis.downtime_resources === 1 ? "recurso" : "recursos"})
            </span>
          ) : (
            "Sin tiempo caído en Uptime y API"
          )}
        </p>
      </div>

      {/* 3. Latencia p95 · {range} */}
      <div
        className="relative rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1 overflow-hidden"
        title={p95Tooltip}
      >
        <div className="absolute inset-x-0 top-0 h-[2px] bg-border-base/80" />
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="inline-flex items-center gap-1 font-medium text-text-muted">
            <span>Latencia p95</span>
            <Info size={11} className="opacity-70" />
          </span>
          <span className="font-mono">{rangeLabel}</span>
        </div>
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          <span
            className={`text-2xl font-bold ${
              kpis.p95_ms === null
                ? "text-text-dim"
                : lowSample
                  ? "text-text-muted"
                  : "text-text-main"
            }`}
          >
            {kpis.p95_ms !== null ? `${Math.round(kpis.p95_ms)} ms` : "—"}
          </span>
          {kpis.p95_delta_pct !== null ? (
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                kpis.p95_delta_pct > 5
                  ? "text-amber-400"
                  : kpis.p95_delta_pct < -5
                    ? "text-emerald-400"
                    : "text-text-dim"
              }`}
              title="Comparación contra el periodo anterior"
            >
              {kpis.p95_delta_pct > 0 ? (
                <ArrowUp size={11} />
              ) : kpis.p95_delta_pct < 0 ? (
                <ArrowDown size={11} />
              ) : null}
              <span>{Math.abs(Math.round(kpis.p95_delta_pct))} %</span>
            </span>
          ) : kpis.p95_ms !== null ? (
            <span className="text-[11px] font-sans text-text-dim">
              sin periodo anterior
            </span>
          ) : null}
        </div>
        <p className="text-[11px] text-text-dim font-mono truncate">
          {kpis.latency_n === 0
            ? "Sin respuestas correctas en el periodo"
            : `n = ${kpis.latency_n}${lowSample ? " · pocas muestras" : ""}`}
        </p>
      </div>

      {/* 4. Pendientes · Ahora */}
      <div className="relative rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1 overflow-hidden">
        <div className={`absolute inset-x-0 top-0 h-[2px] ${pendingBarColor}`} />
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="font-medium text-text-muted">Pendientes</span>
          <span className="font-mono">Ahora</span>
        </div>
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
          <span className="text-2xl font-bold text-text-main">
            {kpis.pending}
          </span>
          <span className="text-xs font-sans text-text-muted">
            {kpis.pending === 1 ? "pendiente" : "pendientes"}
          </span>
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {kpis.pending === 0 ? (
            <span className="text-emerald-400/90">Sin elementos sin reconocer</span>
          ) : kpis.pending_with_incident > 0 ? (
            <span className="text-rose-400 font-medium">
              {kpis.pending_with_incident}{" "}
              {kpis.pending_with_incident === 1
                ? "con incidente abierto"
                : "con incidentes abiertos"}
            </span>
          ) : (
            "Sin incidentes abiertos"
          )}
        </p>
      </div>
    </section>
  );
}
