import type { AlertRule } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import { useCapability } from "../../hooks/useCapability";
import {
  RelativeTime,
  RowActionMenu,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_CELL,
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

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Regla</th>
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
                  tabIndex={0}
                  aria-label={rule.name}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      onSelectRule?.(rule);
                    }
                  }}
                  className={`${getTableRowClass(density)} [&_td]:py-0 group border-b border-border/60 cursor-pointer transition-colors border-l-2 border-l-transparent ${
                    isSelected ? "bg-accent/[0.08]" : "hover:bg-surface-2/60"
                  }`}
                >
                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="font-semibold text-fg text-xs truncate">
                      {rule.name}
                    </div>
                    <div className="text-[11px] font-mono text-muted truncate mt-0.5">
                      {rule.condition}
                    </div>
                  </td>
                  <td className={`${TABLE_CELL} text-xs text-muted whitespace-nowrap`}>
                    {getModuleName ? getModuleName(rule.target_type) : rule.target_type}
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <SeverityBadge severity={rule.severity} />
                  </td>
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    <span>{rule.threshold}</span>
                    <span className="text-muted"> · {rule.cooldown_minutes ?? 15}m</span>
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={snoozed ? "Silenciada" : rule.enabled ? "Activa" : "Pausada"}
                      tone={snoozed ? "warning" : rule.enabled ? "success" : "muted"}
                      shape={snoozed ? "clock" : rule.enabled ? "check" : "pause"}
                    />
                  </td>
                  <td className={`${TABLE_CELL} text-xs font-mono text-muted whitespace-nowrap`}>
                    {rule.last_triggered_at ? (
                      <RelativeTime value={rule.last_triggered_at} />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td
                    className={`${TABLE_CELL} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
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
