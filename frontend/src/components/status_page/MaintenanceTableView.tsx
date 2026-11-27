import type { ScheduledMaintenanceItem } from "../../types/status_page";
import { useCapability } from "../../hooks/useCapability";
import {
  RowActionMenu,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type RowActionMenuItem,
} from "../common/module";
import { Calendar, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";

export interface MaintenanceTableViewProps {
  maintenances: ScheduledMaintenanceItem[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onAddUpdate: (maintenance: ScheduledMaintenanceItem) => void;
  onEdit: (maintenance: ScheduledMaintenanceItem) => void;
  onDelete: (maintenance: ScheduledMaintenanceItem) => void;
}

export default function MaintenanceTableView({
  maintenances,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onAddUpdate,
  onEdit,
  onDelete,
}: MaintenanceTableViewProps) {
  const canUpdate = useCapability("status_page.update");
  const canDelete = useCapability("status_page.delete");
  const allSelected = maintenances.length > 0 && selectedIds.length === maintenances.length;

  if (maintenances.length === 0) {
    return (
      <div className="bg-bg-card border border-border-base rounded-2xl p-10 text-center font-sans">
        <Calendar size={28} className="text-text-dim mx-auto mb-2 opacity-50" />
        <p className="text-text-muted text-xs">
          No hay mantenimientos planificados para esta Status Page.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-bg-card border border-border-base rounded-2xl overflow-hidden shadow-lg font-sans">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={`${TABLE_HEAD_CELL} w-10`}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAll}
                  aria-label="Seleccionar todos los mantenimientos"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Mantenimiento</th>
              <th className={TABLE_HEAD_CELL}>Ventana horaria</th>
              <th className={TABLE_HEAD_CELL}>Avances</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {maintenances.map((m) => {
              const isSelected = selectedIds.includes(m.id);
              const updatesCount = m.updates?.length || 0;
              const menuItems: RowActionMenuItem[] = [];

              if (canUpdate) {
                menuItems.push(
                  {
                    id: "update",
                    label: "Publicar avance",
                    icon: <MessageSquarePlus size={13} />,
                    onClick: () => onAddUpdate(m),
                  },
                  {
                    id: "edit",
                    label: "Editar",
                    icon: <Pencil size={13} />,
                    onClick: () => onEdit(m),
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
                  onClick: () => onDelete(m),
                });
              }

              return (
                <tr
                  key={m.id}
                  className={`${getTableRowClass("compact")} group border-b border-border-base/40 transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleSelect(m.id)}
                      aria-label={`Seleccionar ${m.title}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <StatusPill
                      size="xs"
                      label={
                        m.status === "in_progress"
                          ? "En curso"
                          : m.status === "completed"
                          ? "Completado"
                          : m.status === "cancelled"
                          ? "Cancelado"
                          : "Programado"
                      }
                      tone={
                        m.status === "in_progress"
                          ? "warning"
                          : m.status === "completed"
                          ? "success"
                          : m.status === "cancelled"
                          ? "danger"
                          : "neutral"
                      }
                      shape={
                        m.status === "completed"
                          ? "check"
                          : m.status === "cancelled"
                          ? "revoked"
                          : "clock"
                      }
                    />
                  </td>
                  <td className="px-3 py-2 max-w-[300px]">
                    <div className="font-semibold text-text-main text-xs truncate">{m.title}</div>
                    {m.description && (
                      <div className="text-[11px] text-text-dim truncate mt-0.5">
                        {m.description}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs font-mono text-text-muted whitespace-nowrap">
                    <div>
                      {new Date(m.start_time).toLocaleString("es-ES", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </div>
                    <div className="text-[11px] text-text-dim">
                      →{" "}
                      {new Date(m.end_time).toLocaleString("es-ES", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-xs font-mono text-text-muted whitespace-nowrap">
                    {updatesCount}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <RowActionMenu
                      resourceLabel={m.title}
                      directActions={
                        canUpdate ? (
                          <button
                            type="button"
                            onClick={() => onAddUpdate(m)}
                            title="Publicar avance"
                            className={TABLE_ACTION_BTN}
                          >
                            <MessageSquarePlus size={14} />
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
