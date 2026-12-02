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

function valueToneClass(state: ResourceStateValue | null | undefined): string {
  if (state === "down") return "text-rose-300";
  if (state === "degraded") return "text-amber-300";
  return state === "healthy" ? "text-emerald-300" : "text-text-muted";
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
  const availTone = availInsufficient ? "text-text-muted" : "text-sky-300";

  const latencyProblem =
    latency_p95_ms !== null && latency_limit_ms !== null && latency_p95_ms > latency_limit_ms;
  const latencyTone = latencyProblem
    ? "text-amber-300"
    : latency_sample_warning
      ? "text-text-muted"
      : "text-accent-green";

  const headersTone =
    headers.grade === null ? "text-text-main" : valueToneClass(headers.state);
  const expiryTone =
    next_expiry === null ? "text-text-main" : valueToneClass(next_expiry.state);

  return (
    <section aria-label="Indicadores clave" className="grid grid-cols-2 lg:grid-cols-4 gap-y-3 rounded-xl bg-bg-card px-1 py-2 [&>article:nth-child(even)]:border-l lg:[&>article:not(:first-child)]:border-l">
      {/* 1. Disponibilidad */}
      <article className="min-w-0 border-border-base px-3 py-1 flex flex-col gap-1">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span className="text-sky-300">Disponibilidad · {RANGE_LABELS[range]}</span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${availTone}`}>
            {availInsufficient ? "—" : availability.pct!.toFixed(2)}
          </span>
          {!availInsufficient && <span className="text-xs text-text-muted">%</span>}
        </div>
        <p className="text-xs text-text-muted break-words" title={availability.reason || undefined}>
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
      <article className="min-w-0 border-border-base px-3 py-1 flex flex-col gap-1">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span className="text-accent-green">Latencia p95 · {RANGE_LABELS[range]}</span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${latencyTone}`}>
            {latency_p95_ms === null ? "—" : Math.round(latency_p95_ms)}
          </span>
          {latency_p95_ms !== null && <span className="text-xs text-text-muted">ms</span>}
        </div>
        <p className="text-xs text-text-muted break-words">
          {latency_p95_ms === null
            ? "Sin respuestas correctas en este rango"
            : [
                latency_delta_pct !== null
                  ? `${latency_delta_pct > 0 ? "▲" : "▼"} ${Math.abs(latency_delta_pct).toFixed(0)} % vs. anterior`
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
        className={`min-w-0 border-border-base px-3 py-1 flex flex-col gap-1 ${
          next_expiry && onSelectExpiryCard ? "cursor-pointer hover:border-border-subtle transition-colors" : ""
        }`}
      >
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span className="text-violet-300">Próximo vencimiento</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${expiryTone}`}>
            {next_expiry === null ? "—" : next_expiry.days}
          </span>
          {next_expiry !== null && <span className="text-xs text-text-muted">días</span>}
        </div>
        <p className="text-xs text-text-muted break-words">
          {next_expiry === null ? "Sin SSL o dominio vinculado" : next_expiry.label}
        </p>
      </article>

      {/* 4. Cabeceras */}
      <article
        onClick={onSelectHeadersCard}
        className={`min-w-0 border-border-base px-3 py-1 flex flex-col gap-1 ${
          onSelectHeadersCard ? "cursor-pointer hover:border-border-subtle transition-colors" : ""
        }`}
      >
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span className="text-violet-300">Cabeceras de seguridad</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className={`text-2xl font-semibold tracking-tight ${headersTone}`}>
            {headers.grade ?? "—"}
          </span>
          {headers.grade !== null && headers.score !== null && (
            <span className="text-xs text-text-muted tabular-nums">{headers.score}/100</span>
          )}
        </div>
        <p className="text-xs text-text-muted break-words">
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
