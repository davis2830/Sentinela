import type { IncidentStats } from "../../types/incidents";
import { formatIncidentDuration } from "./incidentFormatters";

interface IncidentKPIStripProps {
  stats?: IncidentStats;
  onQuickFilterSla?: (slaStatus: "all" | "breached" | "at_risk" | "met") => void;
  onQuickFilterActive?: () => void;
}

export default function IncidentKPIStrip({
  stats,
  onQuickFilterSla,
  onQuickFilterActive,
}: IncidentKPIStripProps) {
  const activeCount = stats?.in_progress_count ?? 0;
  const criticalCount = stats?.active_critical ?? 0;
  const unassignedCount = stats?.unassigned_active_count ?? 0;

  const breachedActive = stats?.active_sla_breached_count ?? 0;
  const atRiskActive = stats?.active_sla_at_risk_count ?? 0;
  const pausedActive = stats?.active_sla_paused_count ?? 0;

  const complianceRate = stats?.sla_compliance_rate;
  const resolvedTotal = stats?.resolved_count ?? 0;
  const resolvedWithin = stats?.resolved_within_sla_count ?? 0;
  const resolvedPartial = stats?.resolved_partial_sla_count ?? 0;
  const isEstimatedOnly = Boolean(stats?.sla_compliance_estimated_only);
  const estimatedCount = stats?.sla_estimated_resolved_count ?? 0;

  const mttaSampleSize = stats?.mtta_sample_size ?? 0;
  const mttaValue =
    mttaSampleSize > 0
      ? stats?.median_mtta_minutes ?? stats?.avg_mtta_minutes ?? null
      : null;
  const responseComplianceRate =
    mttaSampleSize > 0 ? stats?.response_sla_compliance_rate ?? null : null;

  const mttrSampleSize = stats?.mttr_sample_size ?? resolvedTotal;
  const mttrValue =
    mttrSampleSize > 0
      ? stats?.median_mttr_minutes ?? stats?.avg_mttr_minutes ?? null
      : null;

  const showFractionFirst = resolvedTotal > 0 && resolvedTotal < 10;

  return (
    <div
      className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-border shadow-sm overflow-hidden"
      aria-label="Indicadores operativos de incidentes"
    >
      {/* 1. Activos */}
      <button
        type="button"
        onClick={onQuickFilterActive}
        title="Filtrar incidentes activos"
        className="text-left px-4 py-2.5 hover:bg-surface-2/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        <div className="text-[11px] font-medium text-muted truncate">
          Incidentes activos
        </div>
        <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
          <span className="text-base font-bold font-mono text-fg">
            {activeCount}
          </span>
          <span className="text-xs text-muted">
            {activeCount === 1 ? "activo" : "activos"}
          </span>
          {criticalCount > 0 && (
            <span className="text-xs font-semibold text-down">
              · {criticalCount} {criticalCount === 1 ? "crítico" : "críticos"}
            </span>
          )}
        </div>
        <div className="text-[11px] text-muted truncate">
          {unassignedCount > 0
            ? `${unassignedCount} sin responsable`
            : activeCount > 0
            ? "Todos con responsable"
            : "Sin incidentes en curso"}
        </div>
      </button>

      {/* 2. SLA en curso */}
      <div className="px-4 py-2.5">
        <div className="text-[11px] font-medium text-muted truncate">
          SLA en curso
        </div>
        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onQuickFilterSla?.("breached")}
            title="Clic para filtrar incidentes fuera de SLA"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-semibold border cursor-pointer transition-colors ${
              breachedActive > 0
                ? "bg-down/15 text-down border-down/30 hover:bg-down/20"
                : "bg-surface-2 text-muted border-border hover:text-fg"
            }`}
          >
            <span>{breachedActive}</span>
            <span className="font-sans text-[11px] font-medium">fuera</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickFilterSla?.("at_risk")}
            title="Clic para filtrar incidentes en riesgo"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-semibold border cursor-pointer transition-colors ${
              atRiskActive > 0
                ? "bg-warn/15 text-warn border-warn/30 hover:bg-warn/20"
                : "bg-surface-2 text-muted border-border hover:text-fg"
            }`}
          >
            <span>{atRiskActive}</span>
            <span className="font-sans text-[11px] font-medium">riesgo</span>
          </button>
        </div>
        <div className="mt-0.5 text-[11px] text-muted truncate">
          {pausedActive > 0
            ? `${pausedActive} pausado${pausedActive === 1 ? "" : "s"} por mantenimiento`
            : breachedActive === 0 && atRiskActive === 0
            ? "Sin incumplimientos activos"
            : "Incidentes abiertos fuera o en riesgo"}
        </div>
      </div>

      {/* 3. Cumplimiento SLA (30 d) */}
      <button
        type="button"
        onClick={() => onQuickFilterSla?.("met")}
        title="Filtrar incidentes dentro de SLA"
        className="text-left px-4 py-2.5 hover:bg-surface-2/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted">
          <span className="truncate">Cumplimiento SLA · 30 d</span>
          {(isEstimatedOnly || estimatedCount > 0) && (
            <span
              className="text-[11px] font-normal text-muted shrink-0"
              title="Incluye incidentes anteriores a la política SLA, calculados con metas por defecto"
            >
              {isEstimatedOnly ? "estimado" : `${estimatedCount} est.`}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
          {resolvedTotal === 0 || complianceRate === null || complianceRate === undefined ? (
            <span className="text-base font-bold font-mono text-fg">—</span>
          ) : showFractionFirst ? (
            <>
              <span className="text-base font-bold font-mono text-fg">
                {resolvedWithin} de {resolvedTotal}
              </span>
              <span className="text-xs font-mono text-muted">
                ({complianceRate}%)
              </span>
            </>
          ) : (
            <>
              <span
                className={`text-base font-bold font-mono ${
                  complianceRate >= 90
                    ? "text-ok"
                    : complianceRate >= 70
                    ? "text-warn"
                    : "text-down"
                }`}
              >
                {complianceRate}%
              </span>
              <span className="text-xs text-muted">
                {resolvedWithin} de {resolvedTotal}
              </span>
            </>
          )}
        </div>
        <div className="text-[11px] text-muted truncate">
          {resolvedTotal > 0
            ? resolvedPartial > 0
              ? `${resolvedPartial} con SLA parcial`
              : "Incidentes resueltos en meta"
            : "Sin incidentes resueltos"}
        </div>
      </button>

      {/* 4. Respuesta (MTTA) */}
      <div className="px-4 py-2.5">
        <div className="text-[11px] font-medium text-muted truncate">
          Respuesta (MTTA)
        </div>
        <div className="mt-0.5 text-base font-bold font-mono text-fg">
          {mttaValue !== null ? formatIncidentDuration(mttaValue) : "—"}
        </div>
        <div className="text-[11px] text-muted truncate">
          {mttaSampleSize === 0 || mttaValue === null
            ? "Sin respuestas registradas"
            : responseComplianceRate !== null
            ? `${responseComplianceRate}% en meta · n = ${mttaSampleSize}`
            : `Mediana · n = ${mttaSampleSize}`}
        </div>
      </div>

      {/* 5. Resolución (MTTR) */}
      <div className="px-4 py-2.5 col-span-2 lg:col-span-1">
        <div className="text-[11px] font-medium text-muted truncate">
          Resolución (MTTR)
        </div>
        <div className="mt-0.5 text-base font-bold font-mono text-fg">
          {mttrValue !== null ? formatIncidentDuration(mttrValue) : "—"}
        </div>
        <div className="text-[11px] text-muted truncate">
          {mttrSampleSize > 0 && mttrValue !== null
            ? `Mediana · n = ${mttrSampleSize}`
            : "Sin incidentes resueltos"}
        </div>
      </div>
    </div>
  );
}
