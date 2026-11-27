import React from "react";
import type { ReportItem, ReportType } from "../../types/reports";
import { useCapability } from "../../hooks/useCapability";
import { getReportStatusMeta } from "./ReportDetailDrawer";
import {
  RelativeTime,
  RowActionMenu,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type RowActionMenuItem,
  type TableDensity,
} from "../common/module";
import { FileSpreadsheet, Printer, Trash2 } from "lucide-react";

const TYPE_LABELS: Record<ReportType, string> = {
  sla: "Disponibilidad medida",
  availability: "Disponibilidad",
  incidents: "Incidentes",
  trends: "Tendencias",
  ssl: "Certificados SSL",
  summary: "Resumen Ejecutivo",
};

interface ReportTableViewProps {
  reports: ReportItem[];
  selectedIds: string[];
  selectedReportId?: string | null;
  density?: TableDensity;
  onToggleSelect: (report: ReportItem) => void;
  onSelectAllToggle: () => void;
  onSelectReport: (report: ReportItem) => void;
  onDelete: (report: ReportItem) => void;
  onExportCSV: (reportId: string, e?: React.MouseEvent) => void;
  onExportPDF: (reportId: string, e?: React.MouseEvent) => void;
}

export default function ReportTableView({
  reports,
  selectedIds,
  selectedReportId,
  density = "compact",
  onToggleSelect,
  onSelectAllToggle,
  onSelectReport,
  onDelete,
  onExportCSV,
  onExportPDF,
}: ReportTableViewProps) {
  const canDelete = useCapability("reports.delete");
  const allSelected = reports.length > 0 && selectedIds.length === reports.length;
  const padY = density === "compact" ? "py-2" : "py-3";

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-bg-card border border-border-base rounded-2xl overflow-hidden shadow-lg">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={`${TABLE_HEAD_CELL} w-10`}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAllToggle}
                  aria-label="Seleccionar todos los reportes"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Informe</th>
              <th className={TABLE_HEAD_CELL}>Tipo</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Período</th>
              <th className={TABLE_HEAD_CELL}>Generado</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((report) => {
              const isSelected = selectedReportId === report.id;
              const statusMeta = getReportStatusMeta(report.status);
              const menuItems: RowActionMenuItem[] = [];

              if (report.status === "completed") {
                menuItems.push(
                  {
                    id: "csv",
                    label: "Exportar CSV",
                    icon: <FileSpreadsheet size={13} />,
                    onClick: () => onExportCSV(report.id),
                  },
                  {
                    id: "html",
                    label: "Informe imprimible (HTML)",
                    icon: <Printer size={13} />,
                    onClick: () => onExportPDF(report.id),
                  }
                );
              }
              if (canDelete) {
                menuItems.push({
                  id: "delete",
                  label: "Eliminar",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  dividerBefore: menuItems.length > 0,
                  onClick: () => onDelete(report),
                });
              }

              return (
                <tr
                  key={report.id}
                  onClick={() => onSelectReport(report)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td
                    className={`px-3 ${padY}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(report);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(report.id)}
                      onChange={() => {}}
                      aria-label={`Seleccionar ${report.title}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className={`px-3 ${padY} max-w-[340px]`}>
                    <div className="font-semibold text-text-main text-xs truncate">
                      {report.title}
                    </div>
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    {TYPE_LABELS[report.report_type] || report.report_type}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                      shape={statusMeta.shape}
                    />
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-dim whitespace-nowrap`}>
                    {report.period_start && report.period_end
                      ? `${new Date(report.period_start).toLocaleDateString("es-ES")} – ${new Date(
                          report.period_end
                        ).toLocaleDateString("es-ES")}`
                      : "—"}
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-dim whitespace-nowrap`}>
                    {report.generated_at ? <RelativeTime value={report.generated_at} /> : "—"}
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu
                      resourceLabel={report.title}
                      directActions={
                        report.status === "completed" ? (
                          <button
                            type="button"
                            onClick={(e) => onExportCSV(report.id, e)}
                            title="Exportar CSV"
                            className={TABLE_ACTION_BTN}
                          >
                            <FileSpreadsheet size={14} />
                          </button>
                        ) : undefined
                      }
                      items={menuItems}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
