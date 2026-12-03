import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
} from "lucide-react";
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

  return (
    <div
      className="grid grid-cols-2 lg:grid-cols-5 gap-3"
      aria-label="Indicadores operativos de incidentes"
    >
      {/* 1. Activos y Críticos */}
      <button
        type="button"
        onClick={onQuickFilterActive}
        className="text-left bg-surface border border-border rounded-2xl p-3.5 hover:border-accent/40 transition-colors shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-muted">
          <span>Incidentes activos</span>
          <AlertOctagon
            size={14}
            className={criticalCount > 0 ? "text-down" : "text-muted"}
            aria-hidden="true"
          />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono text-fg">{activeCount}</span>
          {criticalCount > 0 && (
            <span className="text-[11px] font-semibold text-down">
              {criticalCount} P1
            </span>
          )}
        </div>
        <div className="mt-1 text-[11px] text-muted truncate">
          {unassignedCount > 0
            ? `${unassignedCount} sin responsable`
            : "Todos con responsable"}
        </div>
      </button>

      {/* 2. SLA en curso */}
      <div className="bg-surface border border-border rounded-2xl p-3.5 shadow-sm">
        <div className="flex items-center justify-between text-[11px] font-medium text-muted">
          <span>SLA en curso</span>
          <AlertTriangle
            size={14}
            className={
              breachedActive > 0
                ? "text-down"
                : atRiskActive > 0
                ? "text-warn"
                : "text-muted"
            }
            aria-hidden="true"
          />
        </div>
        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onQuickFilterSla?.("breached")}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-semibold border cursor-pointer transition-colors ${
              breachedActive > 0
                ? "bg-down/15 text-down border-down/30 hover:bg-down/20"
                : "bg-surface-2 text-muted border-border"
            }`}
          >
            <span>{breachedActive}</span>
            <span className="font-sans text-[11px] font-medium">fuera</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickFilterSla?.("at_risk")}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-semibold border cursor-pointer transition-colors ${
              atRiskActive > 0
                ? "bg-warn/15 text-warn border-warn/30 hover:bg-warn/20"
                : "bg-surface-2 text-muted border-border"
            }`}
          >
            <span>{atRiskActive}</span>
            <span className="font-sans text-[11px] font-medium">riesgo</span>
          </button>
        </div>
        <div className="mt-1 text-[11px] text-muted truncate">
          {pausedActive > 0
            ? `${pausedActive} pausado${pausedActive === 1 ? "" : "s"} por mantenimiento`
            : "Clic para filtrar por estado SLA"}
        </div>
      </div>

      {/* 3. Cumplimiento SLA */}
      <button
        type="button"
        onClick={() => onQuickFilterSla?.("met")}
        className="text-left bg-surface border border-border rounded-2xl p-3.5 hover:border-accent/40 transition-colors shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <div className="flex items-center justify-between text-[11px] font-medium text-muted">
          <span>Cumplimiento SLA</span>
          <ShieldCheck
            size={14}
            className={
              complianceRate === null || complianceRate === undefined
                ? "text-muted"
                : complianceRate >= 90
                ? "text-ok"
                : complianceRate >= 70
                ? "text-warn"
                : "text-down"
            }
            aria-hidden="true"
          />
        </div>
        <div className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-xl font-bold font-mono text-fg">
            {complianceRate !== null && complianceRate !== undefined
              ? `${complianceRate}%`
              : "—"}
          </span>
          {(isEstimatedOnly || estimatedCount > 0) && (
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-2 text-muted border border-border"
              title="Incluye incidentes históricos anteriores a la política SLA"
            >
              {isEstimatedOnly ? "estimado" : `${estimatedCount} est.`}
            </span>
          )}
        </div>
        <div className="mt-1 text-[11px] text-muted truncate">
          {resolvedTotal > 0
            ? `${resolvedWithin} de ${resolvedTotal} en meta${
                resolvedPartial > 0 ? ` · ${resolvedPartial} parcial` : ""
              }`
            : "Sin incidentes resueltos aún"}
        </div>
      </button>

      {/* 4. MTTA promedio */}
      <div className="bg-surface border border-border rounded-2xl p-3.5 shadow-sm">
        <div className="flex items-center justify-between text-[11px] font-medium text-muted">
          <span>Respuesta (MTTA)</span>
          <Clock size={14} className="text-muted" aria-hidden="true" />
        </div>
        <div className="mt-1.5 text-xl font-bold font-mono text-fg">
          {formatIncidentDuration(stats?.avg_mtta_minutes)}
        </div>
        <div className="mt-1 text-[11px] text-muted truncate">
          {stats?.response_sla_compliance_rate !== null &&
          stats?.response_sla_compliance_rate !== undefined
            ? `${stats.response_sla_compliance_rate}% dentro de meta`
            : "Tiempo hasta 1.ª respuesta"}
        </div>
      </div>

      {/* 5. MTTR promedio */}
      <div className="bg-surface border border-border rounded-2xl p-3.5 shadow-sm col-span-2 lg:col-span-1">
        <div className="flex items-center justify-between text-[11px] font-medium text-muted">
          <span>Resolución (MTTR)</span>
          <CheckCircle2 size={14} className="text-muted" aria-hidden="true" />
        </div>
        <div className="mt-1.5 text-xl font-bold font-mono text-fg">
          {formatIncidentDuration(stats?.avg_mttr_minutes)}
        </div>
        <div className="mt-1 text-[11px] text-muted truncate">
          {stats?.resolution_sla_compliance_rate !== null &&
          stats?.resolution_sla_compliance_rate !== undefined
            ? `${stats.resolution_sla_compliance_rate}% dentro de meta`
            : "Tiempo hasta resolución"}
        </div>
      </div>
    </div>
  );
}
