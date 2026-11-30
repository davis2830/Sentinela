import { Activity, Clock, ShieldCheck, Timer } from "lucide-react";
import type {
  EndpointOverviewPayload,
  EndpointRange,
  ResourceStateValue,
} from "../../../types/endpointOverview";

const RANGE_LABELS: Record<EndpointRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

function valueToneClass(state: ResourceStateValue | null | undefined, problematicOnly = true): string {
  if (state === "down") return "text-rose-300";
  if (state === "degraded") return "text-amber-300";
  return problematicOnly ? "text-text-main" : "text-emerald-300";
}

/** Four-KPI summary strip for Availability, p95 Latency, Next Expiry and Security Headers. */
export default function EndpointKpiStrip({
  kpis,
  range,
  onSelectHeadersCard,
  onSelectExpiryCard,
}: {
  kpis: EndpointOverviewPayload["kpis"];
  range: EndpointRange;
  onSelectHeadersCard?: () => void;
  onSelectExpiryCard?: () => void;
}) {
  const { availability, latency_p95_ms, latency_p50_ms, latency_delta_pct, latency_n, latency_sample_warning, latency_limit_ms, next_expiry, headers } = kpis;

  const availInsufficient = availability.status === "insufficient" || availability.pct === null;
  const availTone =
    availInsufficient || (availability.pct ?? 100) >= 99
      ? "text-text-main"
      : (availability.pct ?? 100) >= 95
        ? "text-amber-300"
        : "text-rose-300";

  const latencyProblem =
    latency_p95_ms !== null && latency_limit_ms !== null && latency_p95_ms > latency_limit_ms;
  const latencyTone = latencyProblem
    ? "text-amber-300"
    : latency_sample_warning
      ? "text-text-muted"
      : "text-text-main";

  const headersTone =
    headers.grade === null ? "text-text-main" : valueToneClass(headers.state, true);
  const expiryTone =
    next_expiry === null ? "text-text-main" : valueToneClass(next_expiry.state, true);

  return (
    <section aria-label="Indicadores clave" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {/* 1. Disponibilidad */}
      <article className="rounded-xl border border-border-base bg-bg-card px-4 py-3.5 flex flex-col justify-between gap-1.5">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>Disponibilidad · {RANGE_LABELS[range]}</span>
          <Activity size={14} className="text-text-dim" aria-hidden="true" />
        </div>
        <div className="flex items-baseline gap-1">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${availTone}`}>
            {availInsufficient ? "—" : availability.pct!.toFixed(2)}
          </span>
          {!availInsufficient && <span className="text-xs text-text-muted">%</span>}
        </div>
        <p className="text-[11px] text-text-dim truncate" title={availability.reason || undefined}>
          {availInsufficient
            ? availability.reason || `Cobertura ${availability.coverage_pct.toFixed(0)} %`
            : availability.status === "partial"
              ? `Parcial · cobertura ${availability.coverage_pct.toFixed(0)} %${availability.downtime_min > 0 ? ` · ${availability.downtime_min} min caídos` : ""}`
              : availability.downtime_min > 0
                ? `${availability.downtime_min} min caídos acumulados · ${availability.total_checks} checks`
                : `${availability.total_checks} comprobaciones · cobertura ${availability.coverage_pct.toFixed(0)} %`}
        </p>
      </article>

      {/* 2. Latencia p95 */}
      <article className="rounded-xl border border-border-base bg-bg-card px-4 py-3.5 flex flex-col justify-between gap-1.5">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>Latencia p95 · {RANGE_LABELS[range]}</span>
          <Timer size={14} className="text-text-dim" aria-hidden="true" />
        </div>
        <div className="flex items-baseline gap-1">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${latencyTone}`}>
            {latency_p95_ms === null ? "—" : Math.round(latency_p95_ms)}
          </span>
          {latency_p95_ms !== null && <span className="text-xs text-text-muted">ms</span>}
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {latency_p95_ms === null
            ? "Sin respuestas correctas en este rango"
            : [
                latency_delta_pct !== null
                  ? `${latency_delta_pct >= 0 ? "▲" : "▼"} ${Math.abs(latency_delta_pct).toFixed(0)} % vs. anterior`
                  : null,
                latency_p50_ms !== null ? `p50 ${Math.round(latency_p50_ms)} ms` : null,
                `n = ${latency_n}`,
                latency_sample_warning ? "muestra pequeña" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
      </article>

      {/* 3. Próximo vencimiento */}
      <article
        onClick={next_expiry && onSelectExpiryCard ? onSelectExpiryCard : undefined}
        className={`rounded-xl border border-border-base bg-bg-card px-4 py-3.5 flex flex-col justify-between gap-1.5 ${
          next_expiry && onSelectExpiryCard ? "cursor-pointer hover:border-border-subtle transition-colors" : ""
        }`}
      >
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>Próximo vencimiento</span>
          <Clock size={14} className="text-text-dim" aria-hidden="true" />
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${expiryTone}`}>
            {next_expiry === null ? "—" : next_expiry.days}
          </span>
          {next_expiry !== null && <span className="text-xs text-text-muted">días</span>}
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {next_expiry === null ? "Sin SSL o dominio vinculado" : next_expiry.label}
        </p>
      </article>

      {/* 4. Cabeceras */}
      <article
        onClick={onSelectHeadersCard}
        className={`rounded-xl border border-border-base bg-bg-card px-4 py-3.5 flex flex-col justify-between gap-1.5 ${
          onSelectHeadersCard ? "cursor-pointer hover:border-border-subtle transition-colors" : ""
        }`}
      >
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>Cabeceras de seguridad</span>
          <ShieldCheck size={14} className="text-text-dim" aria-hidden="true" />
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className={`text-2xl font-semibold tracking-tight ${headersTone}`}>
            {headers.grade ?? "—"}
          </span>
          {headers.grade !== null && headers.score !== null && (
            <span className="text-xs text-text-muted tabular-nums">{headers.score}/100</span>
          )}
        </div>
        <p className="text-[11px] text-text-dim truncate">
          {headers.grade === null
            ? "Sin evaluación vinculada"
            : headers.state === "healthy"
              ? "Políticas principales presentes"
              : "Degradado · revisar cabeceras"}
        </p>
      </article>
    </section>
  );
}
