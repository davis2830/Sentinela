import type { MaintenanceWindow } from "../../types";
import { useCapability } from "../../hooks/useCapability";
import {
  RowActionMenu,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type RowActionMenuItem,
  type TableDensity,
} from "../common/module";
import {
  BellOff,
  CheckCircle2,
  Edit,
  Globe,
  Play,
  Repeat,
  Shield,
  Trash2,
  XCircle,
} from "lucide-react";

interface MaintenanceTableViewProps {
  windows: MaintenanceWindow[];
  selectedIds: Set<string>;
  selectedWindowId?: string | null;
  density?: TableDensity;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onSelect: (window: MaintenanceWindow) => void;
  onStart: (id: string) => void;
  onComplete: (id: string) => void;
  onCancel?: (id: string) => void;
  onEdit?: (window: MaintenanceWindow) => void;
  onRequestDelete?: (window: MaintenanceWindow) => void;
}

const RECURRENCE_LABELS: Record<string, string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
};

export function MaintenanceTableView({
  windows,
  selectedIds,
  selectedWindowId,
  density = "compact",
  onToggleSelect,
  onSelectAll,
  onSelect,
  onStart,
  onComplete,
  onCancel,
  onEdit,
  onRequestDelete,
}: MaintenanceTableViewProps) {
  const canStart = useCapability("maintenance.start");
  const canComplete = useCapability("maintenance.complete");
  const canCancel = useCapability("maintenance.cancel");
  const canUpdate = useCapability("maintenance.update");
  const canDelete = useCapability("maintenance.delete");

  const allSelected = windows.length > 0 && selectedIds.size === windows.length;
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
                  aria-label="Seleccionar todas las ventanas"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Ventana</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Horario</th>
              <th className={TABLE_HEAD_CELL}>Alcance</th>
              <th className={TABLE_HEAD_CELL}>Políticas</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {windows.map((item) => {
              const isSelected = selectedWindowId === item.id;
              const isLive = item.status === "in_progress" || item.is_active_now;
              const menuItems: RowActionMenuItem[] = [];

              if (item.status === "scheduled" && canStart) {
                menuItems.push({
                  id: "start",
                  label: "Iniciar ahora",
                  icon: <Play size={13} />,
                  onClick: () => onStart(item.id),
                });
              }
              if (item.status === "in_progress" && canComplete) {
                menuItems.push({
                  id: "complete",
                  label: "Marcar completado",
                  icon: <CheckCircle2 size={13} />,
                  onClick: () => onComplete(item.id),
                });
              }
              if (
                onCancel &&
                canCancel &&
                item.status !== "cancelled" &&
                item.status !== "completed"
              ) {
                menuItems.push({
                  id: "cancel",
                  label: "Cancelar ventana",
                  icon: <XCircle size={13} />,
                  onClick: () => onCancel(item.id),
                });
              }
              if (onEdit && canUpdate) {
                menuItems.push({
                  id: "edit",
                  label: "Editar",
                  icon: <Edit size={13} />,
                  dividerBefore: menuItems.length > 0,
                  onClick: () => onEdit(item),
                });
              }
              if (onRequestDelete && canDelete) {
                menuItems.push({
                  id: "delete",
                  label: "Eliminar",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  dividerBefore: !onEdit && menuItems.length > 0,
                  onClick: () => onRequestDelete(item),
                });
              }

              return (
                <tr
                  key={item.id}
                  onClick={() => onSelect(item)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td
                    className={`px-3 ${padY}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(item.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onChange={() => {}}
                      aria-label={`Seleccionar ${item.title}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className={`px-3 ${padY} max-w-[320px]`}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-text-main text-xs truncate">
                        {item.title}
                      </span>
                      {item.recurrence && item.recurrence !== "none" && (
                        <span
                          title={`Recurrente: ${RECURRENCE_LABELS[item.recurrence] || item.recurrence}`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/10 text-sky-400 text-[10px] font-medium shrink-0"
                        >
                          <Repeat size={9} />
                          {RECURRENCE_LABELS[item.recurrence] || item.recurrence}
                        </span>
                      )}
                    </div>
                    {item.description && (
                      <p className="text-[11px] text-text-dim truncate mt-0.5">
                        {item.description}
                      </p>
                    )}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={
                        isLive
                          ? "En curso"
                          : item.status === "completed"
                          ? "Completado"
                          : item.status === "cancelled"
                          ? "Cancelado"
                          : "Programado"
                      }
                      tone={
                        isLive
                          ? "warning"
                          : item.status === "completed"
                          ? "success"
                          : item.status === "cancelled"
                          ? "danger"
                          : "neutral"
                      }
                      shape={
                        isLive
                          ? "clock"
                          : item.status === "completed"
                          ? "check"
                          : item.status === "cancelled"
                          ? "revoked"
                          : "clock"
                      }
                    />
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-muted whitespace-nowrap`}>
                    <div>
                      {new Date(item.start_time).toLocaleString("es-ES", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </div>
                    <div className="text-[11px] text-text-dim">
                      {item.duration_minutes >= 60
                        ? `${Math.floor(item.duration_minutes / 60)}h ${item.duration_minutes % 60}m`
                        : `${item.duration_minutes}m`}
                    </div>
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    {item.targets?.some((t) => t.target_type === "all")
                      ? "Global"
                      : `${item.targets?.length || 0} objetivos`}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <div className="flex items-center gap-2">
                      <span
                        title={
                          item.suppress_notifications
                            ? "Silencia notificaciones"
                            : "No silencia notificaciones"
                        }
                        className={
                          item.suppress_notifications ? "text-amber-400" : "text-text-dim/30"
                        }
                      >
                        <BellOff size={13} />
                      </span>
                      <span
                        title={item.exclude_from_sla ? "Excluido de SLA" : "Cuenta en SLA"}
                        className={
                          item.exclude_from_sla ? "text-emerald-400" : "text-text-dim/30"
                        }
                      >
                        <Shield size={13} />
                      </span>
                      <span
                        title={
                          item.publish_to_status_page
                            ? "Publicado en Status Page"
                            : "Solo interno"
                        }
                        className={
                          item.publish_to_status_page ? "text-sky-400" : "text-text-dim/30"
                        }
                      >
                        <Globe size={13} />
                      </span>
                    </div>
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu
                      resourceLabel={item.title}
                      directActions={
                        item.status === "scheduled" && canStart ? (
                          <button
                            type="button"
                            onClick={() => onStart(item.id)}
                            title="Iniciar mantenimiento"
                            className={TABLE_ACTION_BTN}
                          >
                            <Play size={14} />
                          </button>
                        ) : item.status === "in_progress" && canComplete ? (
                          <button
                            type="button"
                            onClick={() => onComplete(item.id)}
                            title="Completar mantenimiento"
                            className={TABLE_ACTION_BTN}
                          >
                            <CheckCircle2 size={14} />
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
