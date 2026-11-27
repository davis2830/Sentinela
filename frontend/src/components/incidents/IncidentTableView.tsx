import React from "react";
import type { Incident } from "../../types/incidents";
import PriorityBadge from "../common/PriorityBadge";
import { useCapability } from "../../hooks/useCapability";
import { getIncidentStatusMeta } from "./IncidentDetailDrawer";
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
import { Bell, Pencil, Trash2 } from "lucide-react";

export interface IncidentTableViewProps {
  incidents: Incident[];
  selectedIds: string[];
  selectedIncidentId?: string | null;
  density?: TableDensity;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onRowClick: (incident: Incident) => void;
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
  onEdit,
  onDelete,
}: IncidentTableViewProps) {
  const canUpdate = useCapability("incidents.update");
  const canDelete = useCapability("incidents.delete");
  const allSelected = incidents.length > 0 && selectedIds.length === incidents.length;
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
                  onChange={onSelectAll}
                  aria-label="Seleccionar todos los incidentes"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Incidente</th>
              <th className={TABLE_HEAD_CELL}>Prioridad</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Responsable</th>
              <th className={TABLE_HEAD_CELL}>Alertas</th>
              <th className={TABLE_HEAD_CELL}>Apertura</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((incident) => {
              const isSelected = selectedIncidentId === incident.id;
              const statusMeta = getIncidentStatusMeta(incident.status);
              const menuItems: RowActionMenuItem[] = [];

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

              return (
                <tr
                  key={incident.id}
                  onClick={() => onRowClick(incident)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td
                    className={`px-3 ${padY}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(incident.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(incident.id)}
                      onChange={() => {}}
                      aria-label={`Seleccionar ${incident.title}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className={`px-3 ${padY} max-w-[340px]`}>
                    <div className="font-semibold text-text-main text-xs truncate">
                      {incident.title}
                    </div>
                    {incident.impacted_service && (
                      <div className="text-[11px] text-text-dim truncate mt-0.5">
                        {incident.impacted_service}
                      </div>
                    )}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <PriorityBadge priority={incident.priority} />
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                      shape={statusMeta.shape}
                    />
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    <div className="truncate max-w-[160px]">
                      {incident.assigned_to_name || incident.assigned_team_name || "Sin asignar"}
                    </div>
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-muted whitespace-nowrap`}>
                    <span className="inline-flex items-center gap-1">
                      <Bell size={11} className="text-text-dim" />
                      {incident.alerts_count}
                    </span>
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-dim whitespace-nowrap`}>
                    <RelativeTime value={incident.opened_at} />
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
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
