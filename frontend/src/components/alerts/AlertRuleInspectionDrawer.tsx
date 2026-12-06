import type { AlertRule } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import AdminButton from "../common/AdminButton";
import {
  RelativeTime,
  ResourceDetailDrawer,
  formatExactDate,
  formatUserDateTime,
} from "../common/module";
import { Edit2, Moon, Trash2 } from "lucide-react";

export interface AlertRuleInspectionDrawerProps {
  rule: AlertRule | null;
  onClose: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  getModuleName: (targetType: string) => string;
  isItemSnoozed: (snoozedUntil: string | null) => boolean;
  onEdit: (rule: AlertRule) => void;
  onSnooze: (rule: AlertRule) => void;
  onDelete: (rule: AlertRule) => void;
}

export default function AlertRuleInspectionDrawer({
  rule,
  onClose,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  getModuleName,
  isItemSnoozed,
  onEdit,
  onSnooze,
  onDelete,
}: AlertRuleInspectionDrawerProps) {
  if (!rule) return null;

  const snoozed = isItemSnoozed(rule.snoozed_until ?? null);

  return (
    <ResourceDetailDrawer
      focusKey={rule.id}
      ariaLabel={`Detalle de regla ${rule.name}`}
      title={rule.name}
      titleBadge={<SeverityBadge severity={rule.severity} />}
      status={
        snoozed
          ? { label: "Silenciada", tone: "warning", shape: "clock" }
          : rule.enabled
          ? { label: "Activa", tone: "success", shape: "check" }
          : { label: "Pausada", tone: "muted", shape: "pause" }
      }
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Regla anterior"
      nextLabel="Siguiente regla"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminButton
              capability="alerts.update"
              type="button"
              onClick={() => {
                onClose();
                onEdit(rule);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-bg-dark border border-border-base text-text-main hover:border-border-accent text-xs font-medium cursor-pointer"
            >
              <Edit2 size={13} />
              <span>Editar</span>
            </AdminButton>
            <AdminButton
              capability="alerts.snooze"
              type="button"
              onClick={() => onSnooze(rule)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-warn/10 border border-warn/30 text-warn hover:bg-warn/20 text-xs font-medium cursor-pointer"
            >
              <Moon size={13} />
              <span>{snoozed ? "Ajustar silencio" : "Silenciar"}</span>
            </AdminButton>
            <AdminButton
              capability="alerts.delete"
              type="button"
              onClick={() => {
                onClose();
                onDelete(rule);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-down/10 border border-down/30 text-down hover:bg-down/20 text-xs font-medium cursor-pointer"
            >
              <Trash2 size={13} />
              <span>Eliminar</span>
            </AdminButton>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-text-main text-xs font-medium cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs font-sans">
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-bg-dark border border-border-base">
            <span className="text-text-dim block mb-1">Módulo objetivo</span>
            <span className="text-sm font-semibold text-text-main">
              {getModuleName(rule.target_type)}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-dark border border-border-base">
            <span className="text-text-dim block mb-1">Condición</span>
            <span className="text-sm font-mono font-semibold text-accent-green">
              {rule.condition}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-dark border border-border-base">
            <span className="text-text-dim block mb-1">Umbral</span>
            <span className="text-sm font-mono font-semibold text-text-main">
              {rule.threshold}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-dark border border-border-base">
            <span className="text-text-dim block mb-1">Cooldown de re-aviso</span>
            <span className="text-sm font-mono font-semibold text-text-main">
              {rule.cooldown_minutes ?? 15} min
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-bg-dark border border-border-base space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-text-dim">Alcance</span>
            <span className="font-mono text-text-main">
              {rule.target_id ? `Objetivo ${rule.target_id.slice(0, 8)}` : "Global del módulo"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-dim">Auto-resolución al recuperarse</span>
            <span className="font-semibold text-text-main">
              {rule.auto_resolve ? "Activada" : "Desactivada"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-dim">Último disparo</span>
            <span className="font-mono text-text-muted">
              {rule.last_triggered_at ? (
                <RelativeTime value={rule.last_triggered_at} />
              ) : (
                "Sin disparos"
              )}
            </span>
          </div>
          {snoozed && rule.snoozed_until && (
            <div className="flex items-center justify-between text-warn">
              <span>Silenciada hasta</span>
              <span
                className="font-mono"
                title={formatExactDate(rule.snoozed_until)}
              >
                {formatUserDateTime(rule.snoozed_until)}
              </span>
            </div>
          )}
        </div>
      </div>
    </ResourceDetailDrawer>
  );
}
