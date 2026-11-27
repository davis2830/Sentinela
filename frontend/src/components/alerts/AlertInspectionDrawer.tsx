import type { Alert } from "../../types/alerts";
import SeverityBadge from "../common/SeverityBadge";
import AdminButton from "../common/AdminButton";
import {
  RelativeTime,
  ResourceDetailDrawer,
  type StatusIconShape,
  type StatusTone,
} from "../common/module";
import {
  ShieldAlert,
  Clock,
  Zap,
  ExternalLink,
  Activity,
  Flame,
  Moon,
  RotateCcw,
  Eye,
  CheckCircle,
} from "lucide-react";

export interface AlertInspectionDrawerProps {
  alert: Alert | null;
  activeTab: "rca" | "timeline" | "actions";
  onTabChange: (tab: "rca" | "timeline" | "actions") => void;
  onClose: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  getModuleName: (targetType: string) => string;
  getModuleRoute: (targetType: string) => string;
  onNavigate: (route: string) => void;
  isItemSnoozed: (snoozedUntil: string | null) => boolean;
  onCreateIncident: (id: string) => void;
  isCreatingIncident: boolean;
  onSnoozeAlert: (id: string, minutes: number) => void;
  isSnoozing: boolean;
  onUpdateStatus: (id: string, status: "acknowledged" | "resolved") => void;
  isUpdatingStatus: boolean;
}

function getAlertDrawerStatus(alert: Alert): {
  label: string;
  tone: StatusTone;
  shape: StatusIconShape;
} {
  if (alert.status === "resolved") {
    return { label: "Resuelta", tone: "success", shape: "check" };
  }
  if (alert.status === "acknowledged") {
    return { label: "Reconocida", tone: "warning", shape: "clock" };
  }
  return {
    label: "Activa",
    tone: alert.severity === "critical" ? "danger" : "warning",
    shape: alert.severity === "critical" ? "error" : "alert",
  };
}

export default function AlertInspectionDrawer({
  alert,
  activeTab,
  onTabChange,
  onClose,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  getModuleName,
  getModuleRoute,
  onNavigate,
  isItemSnoozed,
  onCreateIncident,
  isCreatingIncident,
  onSnoozeAlert,
  isSnoozing,
  onUpdateStatus,
  isUpdatingStatus,
}: AlertInspectionDrawerProps) {
  if (!alert) return null;

  const tabs: { id: "rca" | "timeline" | "actions"; label: string; icon: React.ReactNode }[] = [
    { id: "rca", label: "Causa Raíz", icon: <ShieldAlert size={13} /> },
    { id: "timeline", label: "Cronología", icon: <Clock size={13} /> },
    { id: "actions", label: "Acciones", icon: <Zap size={13} /> },
  ];

  return (
    <ResourceDetailDrawer
      focusKey={alert.id}
      ariaLabel={`Detalle de alerta ${alert.title}`}
      title={alert.title}
      titleBadge={
        <div className="flex items-center gap-1.5 flex-wrap">
          <SeverityBadge severity={alert.severity} />
          {alert.occurrence_count > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-accent-purple/15 border border-accent-purple/40 text-accent-purple text-[11px] font-mono font-bold">
              x{alert.occurrence_count}
            </span>
          )}
          {alert.is_flapping && (
            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-400 text-[11px] font-semibold">
              Flapping
            </span>
          )}
        </div>
      }
      status={getAlertDrawerStatus(alert)}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Alerta anterior"
      nextLabel="Siguiente alerta"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-text-dim">
            <span className="truncate font-mono">
              {getModuleName(alert.target_type)} · ID {alert.id.slice(0, 8)}
            </span>
            <button
              type="button"
              onClick={() => {
                onNavigate(getModuleRoute(alert.target_type));
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-400 hover:bg-sky-500/20 text-xs font-medium transition-colors shrink-0 cursor-pointer"
            >
              <span>Ver módulo</span>
              <ExternalLink size={11} />
            </button>
          </div>
          <div className="flex items-center gap-1 border-t border-border-base/60 pt-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-accent-green/15 text-accent-green border border-accent-green/30"
                    : "text-text-muted hover:text-text-main hover:bg-bg-dark border border-transparent"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {alert.status === "active" && (
              <AdminButton
                capability="alerts.acknowledge"
                type="button"
                onClick={() => onUpdateStatus(alert.id, "acknowledged")}
                disabled={isUpdatingStatus}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Eye size={13} />
                <span>Reconocer</span>
              </AdminButton>
            )}
            {alert.status !== "resolved" && (
              <AdminButton
                capability="alerts.resolve"
                type="button"
                onClick={() => onUpdateStatus(alert.id, "resolved")}
                disabled={isUpdatingStatus}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <CheckCircle size={13} />
                <span>Resolver</span>
              </AdminButton>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-text-main text-xs font-medium transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      {activeTab === "rca" && (
        <div className="space-y-4 font-sans text-sm">
          <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 space-y-2">
            <span className="text-xs text-text-dim uppercase font-semibold tracking-wider block">
              Descripción de la infracción
            </span>
            <p className="text-text-main text-sm leading-relaxed">{alert.message}</p>
          </div>

          <div
            className={`rounded-2xl p-4 border space-y-2 ${
              alert.is_flapping
                ? "bg-rose-500/10 border-rose-500/30"
                : "bg-bg-dark/60 border-border-base/60"
            }`}
          >
            <div className="flex items-center gap-2">
              <Activity
                size={15}
                className={alert.is_flapping ? "text-rose-400" : "text-emerald-400"}
              />
              <span
                className={`font-semibold text-xs ${
                  alert.is_flapping ? "text-rose-400" : "text-text-main"
                }`}
              >
                Estabilidad & Anti-Flapping
              </span>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              {alert.is_flapping
                ? `Oscilación rápida detectada: ${alert.flapping_count || 3} cambios de estado en menos de 15 minutos.`
                : "Sin oscilaciones rápidas ni flapping en la ventana reciente."}
            </p>
          </div>

          <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <span className="text-xs text-text-dim block mb-0.5">Deduplicación</span>
              <span className="text-xs text-text-muted">Impactos agrupados sin resolución</span>
            </div>
            <span className="px-3 py-1 rounded-full bg-accent-purple/15 border border-accent-purple/40 text-accent-purple font-mono font-bold text-xs">
              {alert.occurrence_count || 1} impactos
            </span>
          </div>

          {alert.metadata && Object.keys(alert.metadata).length > 0 && (
            <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 space-y-3">
              <span className="text-xs text-text-dim uppercase font-semibold tracking-wider block">
                Telemetría & Metadatos
              </span>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                {Object.entries(alert.metadata).map(([key, val]) => (
                  <div
                    key={key}
                    className="bg-bg-card border border-border-base/40 rounded-xl p-2.5"
                  >
                    <span className="text-text-dim block text-[11px] uppercase truncate">
                      {key.replace(/_/g, " ")}
                    </span>
                    <span className="text-accent-green font-semibold truncate block mt-0.5">
                      {typeof val === "object" ? JSON.stringify(val) : String(val)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="space-y-5 font-sans">
          <div className="relative pl-6 space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[11px] before:w-[2px] before:bg-border-base">
            <div className="relative">
              <div className="absolute -left-[29px] top-1 w-4 h-4 rounded-full bg-rose-500 border-4 border-bg-card" />
              <div className="text-xs font-mono text-text-dim">
                <RelativeTime value={alert.triggered_at} />
              </div>
              <h4 className="text-sm font-semibold text-text-main mt-0.5">Disparo inicial</h4>
              <p className="text-xs text-text-muted mt-0.5">
                Primera vez que el objetivo cruzó el umbral configurado.
              </p>
            </div>

            {alert.last_seen_at && (
              <div className="relative">
                <div className="absolute -left-[29px] top-1 w-4 h-4 rounded-full bg-amber-400 border-4 border-bg-card" />
                <div className="text-xs font-mono text-text-dim">
                  <RelativeTime value={alert.last_seen_at} />
                </div>
                <h4 className="text-sm font-semibold text-text-main mt-0.5">
                  Última detección activa
                </h4>
                <p className="text-xs text-text-muted mt-0.5">
                  Ocurrencia #{alert.occurrence_count || 1} registrada por el evaluador.
                </p>
              </div>
            )}

            {isItemSnoozed(alert.snoozed_until) && alert.snoozed_until && (
              <div className="relative">
                <div className="absolute -left-[29px] top-1 w-4 h-4 rounded-full bg-amber-500 border-4 border-bg-card" />
                <div className="text-xs font-mono text-amber-400">
                  Hasta {new Date(alert.snoozed_until).toLocaleString("es-ES")}
                </div>
                <h4 className="text-sm font-semibold text-amber-400 mt-0.5">Silencio activo</h4>
                <p className="text-xs text-text-muted mt-0.5">
                  Notificaciones externas pausadas temporalmente.
                </p>
              </div>
            )}

            {alert.resolved_at ? (
              <div className="relative">
                <div className="absolute -left-[29px] top-1 w-4 h-4 rounded-full bg-emerald-500 border-4 border-bg-card" />
                <div className="text-xs font-mono text-emerald-400">
                  <RelativeTime value={alert.resolved_at} />
                </div>
                <h4 className="text-sm font-semibold text-emerald-400 mt-0.5">
                  {alert.auto_resolved ? "Auto-resuelta al recuperarse" : "Marcada como resuelta"}
                </h4>
              </div>
            ) : (
              <div className="relative">
                <div className="absolute -left-[29px] top-1 w-4 h-4 rounded-full bg-border-base border-4 border-bg-card" />
                <span className="text-xs font-mono text-text-dim block">Actualmente abierta</span>
                <h4 className="text-sm font-semibold text-text-dim mt-0.5">Pendiente de cierre</h4>
              </div>
            )}
          </div>

          <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <span className="text-xs text-text-dim block mb-0.5">Duración del evento</span>
              <span className="text-xs text-text-muted">
                {alert.resolved_at ? "Tiempo total hasta resolución" : "Tiempo activa"}
              </span>
            </div>
            <span className="text-base font-bold font-mono text-sky-400">
              {(() => {
                const start = new Date(alert.triggered_at).getTime();
                const end = alert.resolved_at ? new Date(alert.resolved_at).getTime() : Date.now();
                const diffMinutes = Math.max(1, Math.round((end - start) / 60000));
                if (diffMinutes < 60) return `${diffMinutes} min`;
                return `${Math.floor(diffMinutes / 60)}h ${diffMinutes % 60}m`;
              })()}
            </span>
          </div>
        </div>
      )}

      {activeTab === "actions" && (
        <div className="space-y-4 font-sans">
          <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 space-y-3">
            <span className="text-xs text-text-dim uppercase font-semibold tracking-wider block">
              Elevación a incidente
            </span>
            {alert.incident_id ? (
              <button
                type="button"
                onClick={() => {
                  onNavigate(`/incidents?selected=${alert.incident_id}`);
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-2 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-xs font-semibold hover:bg-rose-500/15 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 truncate">
                  <Flame size={14} className="shrink-0" />
                  <span className="truncate">{alert.incident_title || "Incidente vinculado"}</span>
                </span>
                <ExternalLink size={13} className="shrink-0" />
              </button>
            ) : (
              <div>
                <p className="text-xs text-text-muted mb-3">
                  Crea un incidente formal con responsables, bitácora y análisis RCA.
                </p>
                <AdminButton
                  capability={["alerts.update", "incidents.create"]}
                  type="button"
                  onClick={() => onCreateIncident(alert.id)}
                  disabled={isCreatingIncident}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-rose-500 text-white font-semibold rounded-xl text-xs hover:bg-rose-600 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Flame size={14} />
                  <span>{isCreatingIncident ? "Creando..." : "Elevar a incidente"}</span>
                </AdminButton>
              </div>
            )}
          </div>

          <div className="bg-bg-dark/60 border border-border-base/60 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-text-dim uppercase font-semibold tracking-wider">
                Silenciado (Snooze)
              </span>
              {isItemSnoozed(alert.snoozed_until) && alert.snoozed_until && (
                <span className="text-xs text-amber-400 font-semibold flex items-center gap-1">
                  <Moon size={11} />
                  Hasta{" "}
                  {new Date(alert.snoozed_until).toLocaleTimeString("es-ES", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[30, 60, 240, 1440].map((mins) => (
                <AdminButton
                  capability="alerts.snooze"
                  key={mins}
                  type="button"
                  onClick={() => onSnoozeAlert(alert.id, mins)}
                  disabled={isSnoozing}
                  className="px-3 py-2 bg-bg-card border border-border-base hover:border-amber-400/50 text-text-main hover:text-amber-400 rounded-xl text-xs font-mono font-medium transition-all cursor-pointer"
                >
                  {mins === 30 ? "30m" : mins === 60 ? "1h" : mins === 240 ? "4h" : "24h"}
                </AdminButton>
              ))}
            </div>
            {isItemSnoozed(alert.snoozed_until) && (
              <AdminButton
                capability="alerts.snooze"
                type="button"
                onClick={() => onSnoozeAlert(alert.id, 0)}
                disabled={isSnoozing}
                className="w-full flex items-center justify-center gap-1.5 py-2 border border-border-base bg-bg-card text-text-muted hover:text-text-main rounded-xl text-xs font-medium transition-all cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Quitar silencio</span>
              </AdminButton>
            )}
          </div>
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
