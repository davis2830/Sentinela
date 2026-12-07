import React from "react";
import type { Incident } from "../../types/incidents";
import PriorityBadge from "../common/PriorityBadge";
import { useCapability } from "../../hooks/useCapability";
import { getIncidentStatusMeta } from "./IncidentDetailDrawer";
import IncidentSLABadge from "./IncidentSLABadge";
import { formatIncidentDisplayTitle } from "./incidentFormatters";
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
  getTableRowClass,
  type RowActionMenuItem,
  type TableDensity,
} from "../common/module";
import { Maximize2, Pencil, Trash2 } from "lucide-react";

export interface IncidentTableViewProps {
  incidents: Incident[];
  selectedIds: string[];
  selectedIncidentId?: string | null;
  density?: TableDensity;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onRowClick: (incident: Incident) => void;
  onOpenFullPage?: (e: React.MouseEvent, incident: Incident) => void;
  onEdit: (e: React.MouseEvent, incident: Incident) => void;
  onDelete: (e: React.MouseEvent, incident: Incident) => void;
}

export default function IncidentTableView({
  incidents,
  selectedIds,
  selectedIncidentId,
  density = "compact",
  onToggleSelect,
  onSelectAll,
  onRowClick,
  onOpenFullPage,
  onEdit,
  onDelete,
}: IncidentTableViewProps) {
  const canUpdate = useCapability("incidents.update");
  const canDelete = useCapability("incidents.delete");
  const allSelected = incidents.length > 0 && selectedIds.length === incidents.length;
  const rowHeight = getTableRowClass(density);
  const hasEstimatedSla = incidents.some((i) => i.sla_summary?.is_estimated);

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={TABLE_CHECK_CELL}>
                <SelectionCheckbox
                  checked={allSelected}
                  onChange={() => onSelectAll()}
                  label="Seleccionar todos los incidentes"
                />
              </th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Incidente</th>
              <th className={TABLE_HEAD_CELL}>Prioridad</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>
                <span className="inline-flex items-center gap-1">
                  <span>SLA</span>
                  {hasEstimatedSla && (
                    <span
                      className="text-[10px] font-normal normal-case tracking-normal text-muted"
                      title="Incluye incidentes anteriores a la política SLA, estimados con metas por defecto"
                    >
                      · est.
                    </span>
                  )}
                </span>
              </th>
              <th className={TABLE_HEAD_CELL}>Responsable</th>
              <th className={TABLE_HEAD_CELL}>Apertura</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((incident) => {
              const isSelected = selectedIncidentId === incident.id;
              const statusMeta = getIncidentStatusMeta(incident.status);
              const extraResponders = Math.max(0, (incident.responders?.length || 0) - 1);
              const menuItems: RowActionMenuItem[] = [];

              if (onOpenFullPage) {
                menuItems.push({
                  id: "open-full",
                  label: "Abrir vista completa",
                  icon: <Maximize2 size={13} />,
                  onClick: () =>
                    onOpenFullPage(
                      { stopPropagation: () => {} } as React.MouseEvent,
                      incident,
                    ),
                });
              }

              if (canUpdate) {
                menuItems.push({
                  id: "edit",
                  label: "Editar incidente",
                  icon: <Pencil size={13} />,
                  onClick: () =>
                    onEdit({ stopPropagation: () => {} } as React.MouseEvent, incident),
                });
              }
              if (canDelete) {
                menuItems.push({
                  id: "delete",
                  label: "Eliminar",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  dividerBefore: menuItems.length > 0,
                  onClick: () =>
                    onDelete({ stopPropagation: () => {} } as React.MouseEvent, incident),
                });
              }

              const isChecked = selectedIds.includes(incident.id);
              const isOpen =
                incident.status !== "resolved" && incident.status !== "closed";
              const slaState = incident.sla_summary?.overall_status;
              const accentBorder =
                isOpen && (slaState === "breached" || incident.priority === "critical")
                  ? "border-l-2 border-l-down/85"
                  : isOpen && (slaState === "at_risk" || incident.priority === "high")
                  ? "border-l-2 border-l-warn/75"
                  : "border-l-2 border-l-transparent";

              return (
                <tr
                  key={incident.id}
                  onClick={() => onRowClick(incident)}
                  tabIndex={0}
                  aria-label={formatIncidentDisplayTitle(incident.title)}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      onRowClick(incident);
                    }
                  }}
                  className={`${rowHeight} [&_td]:py-0 group border-b border-border/60 cursor-pointer transition-colors ${accentBorder} ${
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
                      onChange={() => onToggleSelect(incident.id)}
                      label={`Seleccionar ${formatIncidentDisplayTitle(incident.title)}`}
                    />
                  </td>

                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div
                      className="font-semibold text-fg text-xs truncate"
                      title={incident.title}
                    >
                      {formatIncidentDisplayTitle(incident.title)}
                    </div>
                    {incident.impacted_service && (
                      <div className="text-[11px] text-muted truncate mt-0.5">
                        {incident.impacted_service}
                      </div>
                    )}
                  </td>

                  <td className="px-3 whitespace-nowrap">
                    <PriorityBadge priority={incident.priority} />
                  </td>

                  <td className="px-3 whitespace-nowrap">
                    <StatusPill
                      size="xs"
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                      shape={statusMeta.shape}
                    />
                  </td>

                  <td className="px-3 whitespace-nowrap">
                    <IncidentSLABadge
                      sla={incident.sla_summary}
                      compact
                      showEstimatedTag={false}
                    />
                  </td>

                  <td className="px-3 text-xs text-muted whitespace-nowrap">
                    <div className="flex items-center gap-1 max-w-[160px]">
                      <span className="truncate">
                        {incident.assigned_to_name || incident.assigned_team_name || "Sin asignar"}
                      </span>
                      {extraResponders > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-surface-2 border border-border text-[10px] font-mono text-fg shrink-0">
                          +{extraResponders}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 text-xs font-mono text-muted whitespace-nowrap">
                    <RelativeTime value={incident.opened_at} />
                  </td>

                  <td
                    className="px-3 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
                      <RowActionMenu
                        resourceLabel={incident.title}
                        directActions={
                          canUpdate ? (
                            <button
                              type="button"
                              onClick={(e) => onEdit(e, incident)}
                              title="Editar incidente"
                              className={TABLE_ACTION_BTN}
                            >
                              <Pencil size={14} />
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
