import type { ScheduledMaintenanceItem } from "../../types/status_page";
import { useCapability } from "../../hooks/useCapability";
import {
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
      <div className="bg-surface border border-border rounded-2xl p-10 text-center font-sans">
        <Calendar size={28} className="text-muted mx-auto mb-2 opacity-50" />
        <p className="text-muted text-xs">
          No hay mantenimientos planificados para esta Status Page.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-sm font-sans">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={TABLE_CHECK_CELL}>
                <SelectionCheckbox
                  checked={allSelected}
                  onChange={() => onSelectAll()}
                  label="Seleccionar todos los mantenimientos"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Mantenimiento</th>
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
                  className={`${getTableRowClass("compact")} [&_td]:py-0 group border-b border-border/60 transition-colors border-l-2 ${
                    m.status === "in_progress"
                      ? "border-l-warn/75"
                      : "border-l-transparent"
                  } ${
                    isSelected ? "bg-accent/[0.08]" : "hover:bg-surface-2/60"
                  }`}
                >
                  <td
                    className={TABLE_CHECK_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <SelectionCheckbox
                      checked={isSelected}
                      onChange={() => onToggleSelect(m.id)}
                      label={`Seleccionar ${m.title}`}
                    />
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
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
                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="font-semibold text-fg text-xs truncate">{m.title}</div>
                    {m.description && (
                      <div className="text-[11px] text-muted truncate mt-0.5">
                        {m.description}
                      </div>
                    )}
                  </td>
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    <div title={formatExactDate(m.start_time)}>
                      {formatUserDateTime(m.start_time)}
                    </div>
                    <div
                      className="text-[11px] text-muted"
                      title={formatExactDate(m.end_time)}
                    >
                      → {formatUserDateTime(m.end_time)}
                    </div>
                  </td>
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    {updatesCount}
                  </td>
                  <td className={`${TABLE_CELL} text-right whitespace-nowrap`}>
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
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
