import React from "react";
import type { Alert } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import { useCapability } from "../../hooks/useCapability";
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
                  label="Seleccionar todas las alertas"
                />
              </th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Alerta</th>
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

              const accentBorder =
                alert.status !== "resolved" &&
                (alert.severity === "critical" || alert.is_flapping)
                  ? "border-l-2 border-l-down/85"
                  : alert.status !== "resolved" &&
                    (alert.severity === "warning" || alert.status === "acknowledged")
                  ? "border-l-2 border-l-warn/75"
                  : "border-l-2 border-l-transparent";

              return (
                <tr
                  key={alert.id}
                  onClick={() => onSelectAlert(alert)}
                  tabIndex={0}
                  aria-label={alert.title}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      onSelectAlert(alert);
                    }
                  }}
                  className={`${getTableRowClass(density)} [&_td]:py-0 group border-b border-border/60 cursor-pointer transition-colors ${accentBorder} ${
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
                      onChange={(e) => onToggleSelect(alert.id, e)}
                      label={`Seleccionar alerta ${alert.title}`}
                    />
                  </td>
                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-fg text-xs truncate">
                        {alert.title}
                      </span>
                      {alert.occurrence_count > 1 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent/15 text-accent text-[10px] font-mono font-bold shrink-0">
                          x{alert.occurrence_count}
                        </span>
                      )}
                      {alert.is_flapping && (
                        <span className="px-1.5 py-0.5 rounded-full bg-down/15 text-down text-[10px] font-semibold shrink-0">
                          Flapping
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted truncate mt-0.5">{alert.message}</p>
                  </td>
                  <td className={`${TABLE_CELL} text-xs text-muted whitespace-nowrap`}>
                    {getModuleName ? getModuleName(alert.target_type) : alert.target_type}
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <SeverityBadge severity={alert.severity} />
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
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
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    <RelativeTime value={alert.last_seen_at || alert.triggered_at} />
                  </td>
                  <td
                    className={`${TABLE_CELL} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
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
