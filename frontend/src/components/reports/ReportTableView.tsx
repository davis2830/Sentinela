import React from "react";
import type { ReportItem, ReportType } from "../../types/reports";
import { useCapability } from "../../hooks/useCapability";
import { getReportStatusMeta } from "./ReportDetailDrawer";
import {
  RelativeTime,
  RowActionMenu,
  SelectionCheckbox,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_CELL,
  TABLE_CHECK_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  formatExactDate,
  formatUserDateTime,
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

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={TABLE_CHECK_CELL}>
                <SelectionCheckbox
                  checked={allSelected}
                  onChange={() => onSelectAllToggle()}
                  label="Seleccionar todos los reportes"
                />
              </th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Informe</th>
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

              const isChecked = selectedIds.includes(report.id);

              return (
                <tr
                  key={report.id}
                  onClick={() => onSelectReport(report)}
                  tabIndex={0}
                  aria-label={report.title}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      onSelectReport(report);
                    }
                  }}
                  className={`${getTableRowClass(density)} [&_td]:py-0 group border-b border-border/60 cursor-pointer transition-colors border-l-2 ${
                    report.status === "failed"
                      ? "border-l-down/85"
                      : "border-l-transparent"
                  } ${
                    isSelected || isChecked
                      ? "bg-accent/[0.08]"
                      : "hover:bg-surface-2/60"
                  }`}
                >
                  <td
                    className={TABLE_CHECK_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <SelectionCheckbox
                      checked={isChecked}
                      onChange={() => onToggleSelect(report)}
                      label={`Seleccionar ${report.title}`}
                    />
                  </td>
                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="font-semibold text-fg text-xs truncate">
                      {report.title}
                    </div>
                  </td>
                  <td className={`${TABLE_CELL} text-xs text-muted whitespace-nowrap`}>
                    {TYPE_LABELS[report.report_type] || report.report_type}
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                      shape={statusMeta.shape}
                    />
                  </td>
                  <td
                    className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}
                    title={
                      report.period_start && report.period_end
                        ? `${formatExactDate(report.period_start)} – ${formatExactDate(report.period_end)}`
                        : undefined
                    }
                  >
                    {report.period_start && report.period_end
                      ? `${formatUserDateTime(report.period_start)} – ${formatUserDateTime(report.period_end)}`
                      : "—"}
                  </td>
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    {report.generated_at ? <RelativeTime value={report.generated_at} /> : "—"}
                  </td>
                  <td
                    className={`${TABLE_CELL} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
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
                    </div>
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
