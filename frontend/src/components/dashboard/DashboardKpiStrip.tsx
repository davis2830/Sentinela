import { ArrowDown, ArrowUp, Info } from "lucide-react";
import type { DashboardKpis, DashboardRange } from "../../types/dashboard";

const RANGE_LABELS: Record<DashboardRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

interface DashboardKpiStripProps {
  kpis: DashboardKpis;
  range: DashboardRange;
}

export default function DashboardKpiStrip({
  kpis,
  range,
}: DashboardKpiStripProps) {
  const rangeLabel = RANGE_LABELS[range];
  const lowSample = kpis.latency_n > 0 && kpis.latency_n < 30;

  const healthBreakdown = [
    kpis.degraded > 0
      ? `${kpis.degraded} ${kpis.degraded === 1 ? "degradado" : "degradados"}`
      : null,
    kpis.down > 0
      ? `${kpis.down} ${kpis.down === 1 ? "caído" : "caídos"}`
      : null,
    kpis.no_data > 0 ? `${kpis.no_data} sin datos` : null,
  ]
    .filter(Boolean)
    .join(" · ");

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
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const availTooltip =
    "Solo Uptime y Endpoints API, ponderado por tiempo de cobertura real y excluyendo mantenimiento. Las respuestas lentas cuentan como disponibles pero degradadas.";

  const availTone =
    kpis.availability === null
      ? "text-text-dim"
      : kpis.availability >= 99.5
        ? "text-emerald-400"
        : kpis.availability >= 95
          ? "text-amber-400"
          : "text-rose-400";

  return (
    <section
      aria-label="Indicadores principales"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
    >
      {/* 1. Salud · Ahora */}
      <div className="rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1">
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="font-medium text-text-muted">Salud</span>
          <span className="font-mono">Ahora</span>
        </div>
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
          {kpis.total > 0 ? (
            <>
              <span
                className={`text-2xl font-bold ${
                  kpis.down > 0
                    ? "text-rose-400"
                    : kpis.degraded > 0
                      ? "text-amber-400"
                      : "text-emerald-400"
                }`}
              >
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
        <p className="text-[11px] text-text-dim truncate" title={healthBreakdown}>
          {kpis.total === 0
            ? "Sin recursos activos"
            : healthBreakdown || "Todos los recursos activos en verde"}
        </p>
      </div>

      {/* 2. Disponibilidad · {range} */}
      <div
        className="rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1"
        title={availTooltip}
      >
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="inline-flex items-center gap-1 font-medium text-text-muted">
            <span>Disponibilidad</span>
            <Info size={11} className="opacity-70" />
          </span>
          <span className="font-mono">{rangeLabel}</span>
        </div>
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          <span className={`text-2xl font-bold ${availTone}`}>
            {kpis.availability !== null ? `${kpis.availability.toFixed(2)} %` : "—"}
          </span>
          {kpis.coverage_pct !== null && kpis.coverage_pct < 95 && (
            <span className="text-[11px] text-amber-300">
              cobertura {Math.round(kpis.coverage_pct)} %
            </span>
          )}
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {kpis.availability === null
            ? "Sin checks de Uptime/API en el periodo"
            : kpis.downtime_min > 0
              ? `${Math.round(kpis.downtime_min)} min caídos acumulados (${kpis.downtime_resources} ${kpis.downtime_resources === 1 ? "recurso" : "recursos"})`
              : "Sin tiempo caído en Uptime y API"}
        </p>
      </div>

      {/* 3. Latencia p95 · {range} */}
      <div
        className="rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1"
        title={p95Tooltip}
      >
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
          {kpis.p95_delta_pct !== null && (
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
          )}
        </div>
        <p className="text-[11px] text-text-dim font-mono truncate">
          {kpis.latency_n === 0
            ? "Sin respuestas correctas en el periodo"
            : `n = ${kpis.latency_n}${lowSample ? " · pocas muestras" : ""}`}
        </p>
      </div>

      {/* 4. Pendientes · Ahora */}
      <div className="rounded-2xl border border-border-base bg-bg-card px-4 py-3.5 space-y-1">
        <div className="flex items-center justify-between text-[11px] text-text-dim">
          <span className="font-medium text-text-muted">Pendientes</span>
          <span className="font-mono">Ahora</span>
        </div>
        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
          <span
            className={`text-2xl font-bold ${
              kpis.pending === 0
                ? "text-emerald-400"
                : kpis.down > 0
                  ? "text-rose-400"
                  : "text-amber-400"
            }`}
          >
            {kpis.pending}
          </span>
          <span className="text-xs font-sans text-text-muted">
            {kpis.pending === 1 ? "pendiente" : "pendientes"}
          </span>
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {kpis.pending === 0
            ? "Sin elementos sin reconocer"
            : kpis.pending_with_incident > 0
              ? `${kpis.pending_with_incident} con incidente abierto`
              : "Sin incidentes abiertos"}
        </p>
      </div>
    </section>
  );
}
