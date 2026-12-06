import type { MouseEvent } from "react";
import type { Alert } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import AdminButton from "../common/AdminButton";
import {
  SelectionCheckbox,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
  formatUserTime,
} from "../common/module";
import {
  Activity,
  Moon,
  Clock,
  ExternalLink,
  Eye,
  Flame,
  CheckCircle,
} from "lucide-react";

export interface AlertCardsViewProps {
  alerts: Alert[];
  selectedAlertIds: string[];
  isItemSnoozed: (snoozedUntil: string | null) => boolean;
  getModuleName: (targetType: string) => string;
  getModuleRoute: (targetType: string) => string;
  onSelectAlert: (alert: Alert) => void;
  onToggleSelectAlert: (id: string, e: MouseEvent) => void;
  onNavigate: (route: string) => void;
  onSnooze: (alert: Alert) => void;
  onCreateIncident: (id: string) => void;
  isCreatingIncident: boolean;
  onUpdateStatus: (id: string, status: 'acknowledged' | 'resolved') => void;
}

export default function AlertCardsView({
  alerts,
  selectedAlertIds,
  isItemSnoozed,
  getModuleName,
  getModuleRoute,
  onSelectAlert,
  onToggleSelectAlert,
  onNavigate,
  onSnooze,
  onCreateIncident,
  isCreatingIncident,
  onUpdateStatus,
}: AlertCardsViewProps) {
  return (
    <div className="space-y-3">
      {alerts.map((alert: Alert) => {
        const isSelected = selectedAlertIds.includes(alert.id);
        const snoozed = isItemSnoozed(alert.snoozed_until);

        return (
          <div
            key={alert.id}
            onClick={() => onSelectAlert(alert)}
            className={`bg-surface border rounded-2xl p-4 sm:p-5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm cursor-pointer group ${
              isSelected
                ? "border-accent bg-accent/[0.04] ring-1 ring-accent/40"
                : alert.is_flapping
                ? "border-down/50 hover:border-down"
                : "border-border hover:border-accent/40"
            }`}
          >
            <div className="flex items-start gap-3">
              {/* SelectionCheckbox aligned with Connectivity */}
              <div className="mt-0.5 shrink-0">
                <SelectionCheckbox
                  checked={isSelected}
                  onChange={(e) => onToggleSelectAlert(alert.id, e)}
                  label={`Seleccionar alerta ${alert.title}`}
                />
              </div>

              {/* Severity Badge */}
              <div className="mt-0.5 shrink-0">
                <SeverityBadge severity={alert.severity} />
              </div>

              <div className="min-w-0">
                {/* Title, Badges & Indicators */}
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-fg text-sm sm:text-base group-hover:text-accent transition-colors">
                    {alert.title}
                  </h3>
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

                  {/* Deduplication Occurrence Badge */}
                  {alert.occurrence_count > 1 && (
                    <span
                      className="px-2 py-0.5 rounded-full bg-accent/15 border border-accent/30 text-accent text-xs font-mono font-bold"
                      title={`Deduplicada: El evento ha ocurrido ${alert.occurrence_count} veces sin resolver`}
                    >
                      x{alert.occurrence_count}
                    </span>
                  )}

                  {/* Anti-Flapping Pulsing Badge */}
                  {alert.is_flapping && (
                    <span
                      className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-down/15 border border-down/30 text-down text-xs font-semibold animate-pulse"
                      title={`Anti-Flapping: ${alert.flapping_count || 3} cambios de estado en 15m. Severidad auto-escalada.`}
                    >
                      <Activity size={12} />
                      Flapping ({alert.flapping_count || 3})
                    </span>
                  )}

                  {/* Snoozed Badge */}
                  {snoozed && (
                    <span
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-warn/15 border border-warn/30 text-warn text-xs font-medium"
                      title={`Silenciada hasta ${formatExactDate(alert.snoozed_until!)}`}
                    >
                      <Moon size={11} />
                      Silenciada
                    </span>
                  )}

                  {/* Auto-Resolved Badge */}
                  {alert.auto_resolved && (
                    <span
                      className="px-2 py-0.5 rounded-full bg-ok/10 border border-ok/30 text-ok text-xs font-medium"
                      title="Auto-mitigada automáticamente al recuperarse el servicio"
                    >
                      Auto-Mitigada
                    </span>
                  )}
                </div>

                {/* Message */}
                <p className="text-xs sm:text-sm text-muted mt-1 leading-relaxed line-clamp-2">
                  {alert.message}
                </p>

                {/* Timestamps & Module Route Link */}
                <div className="flex items-center gap-3 text-xs font-mono text-muted mt-2 flex-wrap">
                  <span
                    className="flex items-center gap-1 text-xs"
                    title={formatExactDate(alert.triggered_at)}
                  >
                    <Clock size={12} />
                    Inicio: {formatUserDateTime(alert.triggered_at)}
                  </span>

                  {alert.last_seen_at && alert.last_seen_at !== alert.triggered_at && (
                    <>
                      <span>·</span>
                      <span
                        className="text-xs text-muted"
                        title={formatExactDate(alert.last_seen_at)}
                      >
                        Último: {formatUserTime(alert.last_seen_at)}
                      </span>
                    </>
                  )}

                  <span>·</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate(getModuleRoute(alert.target_type));
                    }}
                    className="flex items-center gap-1 text-accent hover:underline font-medium cursor-pointer"
                    title="Ir al módulo de monitoreo"
                  >
                    <span>Módulo: {getModuleName(alert.target_type)}</span>
                    <ExternalLink size={10} />
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div
              className="flex items-center gap-2 self-end md:self-center shrink-0 flex-wrap"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Inspect Button */}
              <button
                type="button"
                onClick={() => onSelectAlert(alert)}
                className="p-1.5 text-muted hover:text-accent hover:bg-accent/10 rounded-full transition-colors cursor-pointer"
                title="Inspeccionar diagnóstico RCA y cronología"
              >
                <Eye size={15} />
              </button>

              {/* Snooze Button */}
              <AdminButton
                capability="alerts.snooze"
                type="button"
                onClick={() => onSnooze(alert)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  snoozed
                    ? "text-warn bg-warn/15 hover:bg-warn/25"
                    : "text-muted hover:text-warn hover:bg-warn/10"
                }`}
                title={snoozed ? "Configurar / Desactivar silencio" : "Silenciar alerta"}
              >
                <Moon size={15} />
              </AdminButton>

              {/* Incident Button */}
              {alert.incident_id ? (
                <span
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-down/10 border border-down/30 text-down rounded-full text-xs font-mono font-bold"
                  title={alert.incident_title || "Incidente vinculado"}
                >
                  <Flame size={13} /> Incidente Vinc.
                </span>
              ) : (
                <AdminButton
                  capability={["alerts.update", "incidents.create"]}
                  type="button"
                  onClick={() => onCreateIncident(alert.id)}
                  disabled={isCreatingIncident}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-down/10 border border-down/30 text-down hover:bg-down hover:text-accent-fg rounded-full text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
                  title="Elevar esta alerta a Incidente"
                >
                  <Flame size={13} />
                  Crear incidente
                </AdminButton>
              )}

              {/* Acknowledge Button */}
              {alert.status === "active" && (
                <AdminButton
                  capability="alerts.acknowledge"
                  type="button"
                  onClick={() => onUpdateStatus(alert.id, "acknowledged")}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-warn/10 border border-warn/30 text-warn hover:bg-warn hover:text-accent-fg rounded-full text-xs font-semibold transition-all cursor-pointer"
                  title="Reconocer alerta"
                >
                  <Eye size={13} />
                  Reconocer
                </AdminButton>
              )}

              {/* Resolve Button */}
              {alert.status !== "resolved" && (
                <AdminButton
                  capability="alerts.resolve"
                  type="button"
                  onClick={() => onUpdateStatus(alert.id, "resolved")}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-ok/10 border border-ok/30 text-ok hover:bg-ok hover:text-accent-fg rounded-full text-xs font-semibold transition-all cursor-pointer"
                  title="Marcar como resuelta"
                >
                  <CheckCircle size={13} />
                  Resolver
                </AdminButton>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
