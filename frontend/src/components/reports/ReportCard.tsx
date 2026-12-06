import AdminButton from "../common/AdminButton";
import React from "react";
import type { ReportItem, ReportType } from "../../types/reports";
import { getReportStatusMeta } from "./ReportDetailDrawer";
import {
  SelectionCheckbox,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
} from "../common/module";
import {
  FileText,
  ShieldCheck,
  Activity,
  AlertTriangle,
  TrendingUp,
  FileSpreadsheet,
  Printer,
  Trash2,
  Eye,
  Calendar,
  Layers,
} from "lucide-react";

interface ReportCardProps {
  report: ReportItem;
  isSelected: boolean;
  onToggleSelect: (report: ReportItem) => void;
  onSelectReport: (report: ReportItem) => void;
  onDelete: (report: ReportItem) => void;
  onExportCSV: (reportId: string, e?: React.MouseEvent) => void;
  onExportPDF: (reportId: string, e?: React.MouseEvent) => void;
}

export default function ReportCard({
  report,
  isSelected,
  onToggleSelect,
  onSelectReport,
  onDelete,
  onExportCSV,
  onExportPDF,
}: ReportCardProps) {
  const getTypeMeta = (type: ReportType) => {
    switch (type) {
      case "sla":
        return {
          label: "Disponibilidad medida",
          icon: <ShieldCheck size={16} className="text-ok" />,
          color: "text-ok",
          bg: "bg-ok/10",
          border: "border-ok/20",
        };
      case "availability":
        return {
          label: "Disponibilidad",
          icon: <Activity size={16} className="text-accent" />,
          color: "text-accent",
          bg: "bg-accent/10",
          border: "border-accent/20",
        };
      case "ssl":
        return {
          label: "Certificados SSL",
          icon: <ShieldCheck size={16} className="text-accent" />,
          color: "text-accent",
          bg: "bg-accent/10",
          border: "border-accent/20",
        };
      case "incidents":
        return {
          label: "Incidentes & RCA",
          icon: <AlertTriangle size={16} className="text-down" />,
          color: "text-down",
          bg: "bg-down/10",
          border: "border-down/20",
        };
      case "trends":
        return {
          label: "Tendencias & Latencia",
          icon: <TrendingUp size={16} className="text-warn" />,
          color: "text-warn",
          bg: "bg-warn/10",
          border: "border-warn/20",
        };
      case "summary":
      default:
        return {
          label: "Resumen Ejecutivo",
          icon: <FileText size={16} className="text-fg" />,
          color: "text-fg",
          bg: "bg-surface-2",
          border: "border-border",
        };
    }
  };

  const meta = getTypeMeta(report.report_type);
  const statusMeta = getReportStatusMeta(report.status);
  const targetCount = report.parameters?.target_ids?.length;

  const slaVal =
    report.data?.overall_sla ??
    report.data?.summary?.overall_sla_percentage;
  const mttrVal =
    report.data?.mttr_minutes ??
    report.data?.summary?.mttr_minutes;
  const remainingBudget = report.data?.remaining_budget_minutes;

  return (
    <div
      onClick={() => onSelectReport(report)}
      className={`group relative bg-surface border rounded-2xl p-4 sm:p-5 hover:border-accent/50 transition-all cursor-pointer shadow-sm flex flex-col justify-between ${
        isSelected
          ? "border-accent ring-1 ring-accent/40 bg-accent/[0.04]"
          : "border-border"
      }`}
    >
      <div>
        {/* Top bar: Selection checkbox & Type Badge */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <SelectionCheckbox
              checked={isSelected}
              onChange={() => onToggleSelect(report)}
              label={`Seleccionar ${report.title}`}
            />
            <div className={`p-1.5 rounded-xl ${meta.bg} ${meta.border} border`}>
              {meta.icon}
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${meta.bg} ${meta.color} ${meta.border}`}
          >
            {meta.label}
          </span>
        </div>

        {/* Title */}
        <h3 className="font-semibold text-fg text-sm group-hover:text-accent transition-colors line-clamp-1 mb-1">
          {report.title}
        </h3>

        {/* Period & Target Scope */}
        <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-xs text-muted mb-4">
          <span
            className="flex items-center gap-1 font-mono text-[11px]"
            title={
              report.period_start && report.period_end
                ? `${formatExactDate(report.period_start)} – ${formatExactDate(report.period_end)}`
                : undefined
            }
          >
            <Calendar size={12} className="shrink-0" />
            {report.period_start ? formatUserDateTime(report.period_start) : "N/A"} —{" "}
            {report.period_end ? formatUserDateTime(report.period_end) : "N/A"}
          </span>

          {targetCount && targetCount > 0 ? (
            <span className="flex items-center gap-1 text-accent font-medium text-xs">
              <Layers size={11} />
              {targetCount} {targetCount === 1 ? "objetivo" : "objetivos"}
            </span>
          ) : (
            <span className="text-xs">Todos los objetivos</span>
          )}
        </div>

        {/* Metric Card / SLA Gauge */}
        {report.status === "completed" && slaVal != null && (
          <div className="bg-surface-2/60 border border-border rounded-xl p-3 mb-4 space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-muted uppercase font-semibold">
                Disponibilidad observada
              </span>
              <span className="text-base font-bold font-mono text-ok">
                {slaVal.toFixed(2)}%
              </span>
            </div>
            {/* Progress bar */}
            <div className="w-full bg-border h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-ok h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(slaVal, 100)}%` }}
              />
            </div>
            {remainingBudget !== undefined && (
              <div className="flex items-center justify-between text-xs text-muted font-mono pt-0.5">
                <span>Budget restante:</span>
                <span className="text-accent font-medium">{remainingBudget} min</span>
              </div>
            )}
          </div>
        )}

        {report.status === "completed" && report.report_type === "incidents" && (
          <div className="bg-surface-2/60 border border-border rounded-xl p-3 mb-4 grid grid-cols-2 gap-2">
            <div>
              <span className="text-xs uppercase font-semibold text-muted block">
                Incidentes
              </span>
              <span className="text-base font-bold font-mono text-fg">
                {report.data?.total_incidents ?? 0}
              </span>
            </div>
            <div>
              <span className="text-xs uppercase font-semibold text-muted block">
                MTTR Prom.
              </span>
              <span className="text-base font-bold font-mono text-accent">
                {mttrVal ?? 0}m
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Footer: Status + Actions */}
      <div className="pt-3 border-t border-border flex items-center justify-between">
        <StatusPill
          size="xs"
          label={statusMeta.label}
          tone={statusMeta.tone}
          shape={statusMeta.shape}
        />

        {/* Action icons */}
        <div
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onSelectReport(report)}
            title="Ver detalle"
            className="p-1.5 text-muted hover:text-accent hover:bg-surface-2 rounded-lg transition-colors cursor-pointer"
          >
            <Eye size={15} />
          </button>

          {report.status === "completed" && (
            <>
              <button
                type="button"
                onClick={(e) => onExportCSV(report.id, e)}
                title="Exportar CSV (UTF-8 BOM)"
                className="p-1.5 text-muted hover:text-ok hover:bg-surface-2 rounded-lg transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={15} />
              </button>
              <button
                type="button"
                onClick={(e) => onExportPDF(report.id, e)}
                title="Informe imprimible (HTML)"
                className="p-1.5 text-muted hover:text-accent hover:bg-surface-2 rounded-lg transition-colors cursor-pointer"
              >
                <Printer size={15} />
              </button>
            </>
          )}

          <AdminButton
            capability="reports.delete"
            type="button"
            onClick={() => onDelete(report)}
            title="Eliminar reporte"
            className="p-1.5 text-muted hover:text-down hover:bg-surface-2 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 size={15} />
          </AdminButton>
        </div>
      </div>
    </div>
  );
}
