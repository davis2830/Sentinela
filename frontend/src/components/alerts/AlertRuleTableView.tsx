import type { AlertRule } from "../../types/alerts";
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
import { Edit2, Moon, Trash2 } from "lucide-react";

export interface AlertRuleTableViewProps {
  rules: AlertRule[];
  selectedRuleId?: string | null;
  density?: TableDensity;
  getModuleName?: (targetType: string) => string;
  isItemSnoozed?: (snoozedUntil: string | null) => boolean;
  onSelectRule?: (rule: AlertRule) => void;
  onEdit: (rule: AlertRule) => void;
  onDelete: (rule: AlertRule) => void;
  onSnooze: (rule: AlertRule) => void;
}

export default function AlertRuleTableView({
  rules,
  selectedRuleId,
  density = "compact",
  getModuleName,
  isItemSnoozed,
  onSelectRule,
  onEdit,
  onDelete,
  onSnooze,
}: AlertRuleTableViewProps) {
  const canUpdate = useCapability("alerts.update");
  const canSnooze = useCapability("alerts.snooze");
  const canDelete = useCapability("alerts.delete");
  const padY = density === "compact" ? "py-2" : "py-3";

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-bg-card border border-border-base rounded-2xl overflow-hidden shadow-lg">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={TABLE_HEAD_CELL}>Regla</th>
              <th className={TABLE_HEAD_CELL}>Módulo</th>
              <th className={TABLE_HEAD_CELL}>Severidad</th>
              <th className={TABLE_HEAD_CELL}>Umbral / Cooldown</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={TABLE_HEAD_CELL}>Último disparo</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => {
              const isSelected = selectedRuleId === rule.id;
              const snoozed = isItemSnoozed ? isItemSnoozed(rule.snoozed_until ?? null) : false;
              const menuItems: RowActionMenuItem[] = [];

              if (canUpdate) {
                menuItems.push({
                  id: "edit",
                  label: "Editar regla",
                  icon: <Edit2 size={13} />,
                  onClick: () => onEdit(rule),
                });
              }
              if (canSnooze) {
                menuItems.push({
                  id: "snooze",
                  label: snoozed ? "Ajustar silencio" : "Silenciar regla",
                  icon: <Moon size={13} />,
                  onClick: () => onSnooze(rule),
                });
              }
              if (canDelete) {
                menuItems.push({
                  id: "delete",
                  label: "Eliminar",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  dividerBefore: menuItems.length > 0,
                  onClick: () => onDelete(rule),
                });
              }

              return (
                <tr
                  key={rule.id}
                  onClick={() => onSelectRule?.(rule)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td className={`px-3 ${padY} max-w-[320px]`}>
                    <div className="font-semibold text-text-main text-xs truncate">
                      {rule.name}
                    </div>
                    <div className="text-[11px] font-mono text-text-dim truncate mt-0.5">
                      {rule.condition}
                    </div>
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    {getModuleName ? getModuleName(rule.target_type) : rule.target_type}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <SeverityBadge severity={rule.severity} />
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-muted whitespace-nowrap`}>
                    <span>{rule.threshold}</span>
                    <span className="text-text-dim"> · {rule.cooldown_minutes ?? 15}m</span>
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={snoozed ? "Silenciada" : rule.enabled ? "Activa" : "Pausada"}
                      tone={snoozed ? "warning" : rule.enabled ? "success" : "muted"}
                      shape={snoozed ? "clock" : rule.enabled ? "check" : "pause"}
                    />
                  </td>
                  <td className={`px-3 ${padY} text-xs font-mono text-text-dim whitespace-nowrap`}>
                    {rule.last_triggered_at ? (
                      <RelativeTime value={rule.last_triggered_at} />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu
                      resourceLabel={rule.name}
                      directActions={
                        canUpdate ? (
                          <button
                            type="button"
                            onClick={() => onEdit(rule)}
                            title="Editar regla"
                            className={TABLE_ACTION_BTN}
                          >
                            <Edit2 size={14} />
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
