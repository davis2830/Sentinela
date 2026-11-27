import React from "react";
import type { Alert } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import { useCapability } from "../../hooks/useCapability";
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
import { CheckCircle, Eye, Flame, Moon } from "lucide-react";

export interface AlertTableViewProps {
  alerts: Alert[];
  selectedIds: string[];
  selectedAlertId?: string | null;
  density?: TableDensity;
  getModuleName?: (targetType: string) => string;
  onToggleSelect: (id: string, e: React.MouseEvent) => void;
  onSelectAll: () => void;
  onSelectAlert: (alert: Alert) => void;
  onSnooze: (alert: Alert, e: React.MouseEvent) => void;
  onCreateIncident: (id: string, e: React.MouseEvent) => void;
  onAcknowledge: (id: string, e: React.MouseEvent) => void;
  onResolve: (id: string, e: React.MouseEvent) => void;
  isCreatingIncident?: boolean;
}

export default function AlertTableView({
  alerts,
  selectedIds,
  selectedAlertId,
  density = "compact",
  getModuleName,
  onToggleSelect,
  onSelectAll,
  onSelectAlert,
  onSnooze,
  onCreateIncident,
  onAcknowledge,
  onResolve,
  isCreatingIncident,
}: AlertTableViewProps) {
  const canAck = useCapability("alerts.acknowledge");
  const canResolve = useCapability("alerts.resolve");
  const canSnooze = useCapability("alerts.snooze");
  const canIncident = useCapability(["alerts.update", "incidents.create"]);
  const allSelected = alerts.length > 0 && selectedIds.length === alerts.length;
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
                  aria-label="Seleccionar todas las alertas"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Alerta</th>
              <th className={TABLE_HEAD_CELL}>Módulo</th>
              <th className={TABLE_HEAD_CELL}>Severidad</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Detección</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((alert) => {
              const isChecked = selectedIds.includes(alert.id);
              const isSelected = selectedAlertId === alert.id;
              const menuItems: RowActionMenuItem[] = [];

              if (alert.status === "active" && canAck) {
                menuItems.push({
                  id: "ack",
                  label: "Reconocer",
                  icon: <Eye size={13} />,
                  onClick: () =>
                    onAcknowledge(alert.id, { stopPropagation: () => {} } as React.MouseEvent),
                });
              }
              if (alert.status !== "resolved" && canResolve) {
                menuItems.push({
                  id: "resolve",
                  label: "Resolver",
                  icon: <CheckCircle size={13} />,
                  onClick: () =>
                    onResolve(alert.id, { stopPropagation: () => {} } as React.MouseEvent),
                });
              }
              if (alert.status !== "resolved" && canSnooze) {
                menuItems.push({
                  id: "snooze",
                  label: "Silenciar (Snooze)",
                  icon: <Moon size={13} />,
                  onClick: () =>
                    onSnooze(alert, { stopPropagation: () => {} } as React.MouseEvent),
                });
              }
              if (!alert.incident_id && alert.status !== "resolved" && canIncident) {
                menuItems.push({
                  id: "incident",
                  label: "Crear incidente",
                  icon: <Flame size={13} />,
                  disabled: Boolean(isCreatingIncident),
                  dividerBefore: menuItems.length > 0,
                  onClick: () =>
                    onCreateIncident(alert.id, { stopPropagation: () => {} } as React.MouseEvent),
                });
              }

              return (
                <tr
                  key={alert.id}
                  onClick={() => onSelectAlert(alert)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td
                    className={`px-3 ${padY}`}
                    onClick={(e) => onToggleSelect(alert.id, e)}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}}
                      aria-label={`Seleccionar alerta ${alert.title}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className={`px-3 ${padY} max-w-[360px]`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-text-main text-xs truncate">
                        {alert.title}
                      </span>
                      {alert.occurrence_count > 1 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent-purple/15 text-accent-purple text-[10px] font-mono font-bold shrink-0">
                          x{alert.occurrence_count}
                        </span>
                      )}
                      {alert.is_flapping && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 text-[10px] font-semibold shrink-0">
                          Flapping
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-text-dim truncate mt-0.5">{alert.message}</p>
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    {getModuleName ? getModuleName(alert.target_type) : alert.target_type}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <SeverityBadge severity={alert.severity} />
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={
                        alert.status === "resolved"
                          ? "Resuelta"
                          : alert.status === "acknowledged"
                          ? "Reconocida"
                          : "Activa"
                      }
                      tone={
                        alert.status === "resolved"
                          ? "success"
                          : alert.status === "acknowledged"
                          ? "warning"
                          : alert.severity === "critical"
                          ? "danger"
                          : "warning"
                      }
                      shape={
                        alert.status === "resolved"
                          ? "check"
                          : alert.status === "acknowledged"
                          ? "clock"
                          : "alert"
                      }
                    />
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-dim whitespace-nowrap`}>
                    <RelativeTime value={alert.last_seen_at || alert.triggered_at} />
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu
                      resourceLabel={alert.title}
                      directActions={
                        alert.status !== "resolved" && canResolve ? (
                          <button
                            type="button"
                            onClick={(e) => onResolve(alert.id, e)}
                            title="Resolver alerta"
                            className={TABLE_ACTION_BTN}
                          >
                            <CheckCircle size={14} />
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
