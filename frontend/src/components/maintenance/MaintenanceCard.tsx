import AdminButton from "../common/AdminButton";
import React from "react";
import {
  Calendar,
  Clock,
  Play,
  CheckCircle2,
  BellOff,
  Shield,
  Repeat,
  ChevronRight,
  Layers,
} from "lucide-react";
import type { MaintenanceWindow } from "../../types";
import {
  SelectionCheckbox,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
} from "../common/module";

interface MaintenanceCardProps {
  window: MaintenanceWindow;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  onSelect: (window: MaintenanceWindow) => void;
  onStart: (id: string) => void;
  onComplete: (id: string) => void;
  isStarting?: boolean;
  isCompleting?: boolean;
}

export const MaintenanceCard: React.FC<MaintenanceCardProps> = ({
  window: item,
  isSelected = false,
  onToggleSelect,
  onSelect,
  onStart,
  onComplete,
  isStarting,
  isCompleting,
}) => {
  const startDate = new Date(item.start_time);
  const endDate = new Date(item.end_time);
  const now = new Date();
  const isRunning = item.status === "in_progress";
  const isInsideWindow = now >= startDate && now <= endDate;

  // Helper for dynamic countdown or time status
  const getTimeStatus = () => {
    if (item.status === "completed") return { label: "Completado", color: "text-ok" };
    if (item.status === "cancelled") return { label: "Cancelado", color: "text-down" };

    if (isRunning) {
      const diffMinutes = Math.max(0, Math.floor((endDate.getTime() - now.getTime()) / (1000 * 60)));
      const hours = Math.floor(diffMinutes / 60);
      const mins = diffMinutes % 60;
      return {
        label: hours > 0 ? `En curso (restan ${hours}h ${mins}m)` : `En curso (restan ${mins}m)`,
        color: "text-warn font-bold",
      };
    }

    // Scheduled
    if (isInsideWindow) {
      const diffMinutes = Math.max(0, Math.floor((endDate.getTime() - now.getTime()) / (1000 * 60)));
      const hours = Math.floor(diffMinutes / 60);
      const mins = diffMinutes % 60;
      return {
        label: hours > 0 ? `En horario (restan ${hours}h ${mins}m)` : `En horario (restan ${mins}m)`,
        color: "text-accent font-semibold",
      };
    }

    const diffHours = Math.floor((startDate.getTime() - now.getTime()) / (1000 * 60 * 60));
    if (diffHours < 0) return { label: "Horario expirado", color: "text-muted" };
    if (diffHours < 24) return { label: `Inicia en ${diffHours}h`, color: "text-accent" };
    const diffDays = Math.floor(diffHours / 24);
    return { label: `Inicia en ${diffDays} día${diffDays > 1 ? "s" : ""}`, color: "text-muted" };
  };

  const timeStatus = getTimeStatus();

  return (
    <div
      onClick={() => onSelect(item)}
      className={`bg-surface border rounded-2xl p-4 sm:p-5 transition-all duration-200 cursor-pointer group flex flex-col justify-between relative overflow-hidden shadow-sm ${
        isSelected
          ? "border-accent bg-accent/[0.04] ring-1 ring-accent/40"
          : isRunning
          ? "border-warn/50 hover:border-warn"
          : isInsideWindow && item.status === "scheduled"
          ? "border-accent/40 hover:border-accent"
          : "border-border hover:border-accent/50"
      }`}
    >
      {/* Top indicator for active windows */}
      {isRunning && (
        <div className="absolute top-0 left-0 right-0 h-1 bg-warn animate-pulse" />
      )}
      {isInsideWindow && item.status === "scheduled" && (
        <div className="absolute top-0 left-0 right-0 h-1 bg-accent opacity-75" />
      )}

      {/* Top Header */}
      <div>
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            {onToggleSelect && (
              <SelectionCheckbox
                checked={isSelected}
                onChange={() => onToggleSelect(item.id)}
                label={`Seleccionar ${item.title}`}
              />
            )}
            <StatusPill
              size="xs"
              label={
                isRunning
                  ? "En curso"
                  : item.status === "scheduled" && isInsideWindow
                  ? "En horario"
                  : item.status === "completed"
                  ? "Completado"
                  : item.status === "cancelled"
                  ? "Cancelado"
                  : "Programado"
              }
              tone={
                isRunning
                  ? "warning"
                  : item.status === "completed"
                  ? "success"
                  : item.status === "cancelled"
                  ? "danger"
                  : "neutral"
              }
              shape={
                item.status === "completed"
                  ? "check"
                  : item.status === "cancelled"
                  ? "revoked"
                  : "clock"
              }
            />

            {item.recurrence && item.recurrence !== "none" && (
              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-surface-2 text-muted border border-border flex items-center gap-1">
                <Repeat size={10} className="text-accent" />
                {item.recurrence === "weekly" ? "Semanal" : item.recurrence === "biweekly" ? "Quincenal" : "Mensual"}
              </span>
            )}
          </div>

          <div className={`text-xs font-mono shrink-0 ${timeStatus.color}`}>
            {timeStatus.label}
          </div>
        </div>

        {/* Title and Description */}
        <h3 className="text-sm sm:text-base font-bold text-fg group-hover:text-accent transition-colors line-clamp-1 mb-1">
          {item.title}
        </h3>
        <p className="text-xs text-muted line-clamp-2 mb-4 leading-relaxed">
          {item.description || "Sin descripción adicional para este mantenimiento."}
        </p>

        {/* Fechas y Horas */}
        <div className="p-3 bg-surface-2/60 border border-border rounded-xl space-y-1.5 mb-4 text-xs font-mono">
          <div className="flex items-center justify-between text-muted">
            <span className="flex items-center gap-1.5 text-muted">
              <Calendar size={13} className="text-accent" /> Inicio:
            </span>
            <span className="text-fg" title={formatExactDate(item.start_time)}>
              {formatUserDateTime(item.start_time)}
            </span>
          </div>
          <div className="flex items-center justify-between text-muted">
            <span className="flex items-center gap-1.5 text-muted">
              <Clock size={13} className="text-warn" /> Fin:
            </span>
            <span className="text-fg" title={formatExactDate(item.end_time)}>
              {formatUserDateTime(item.end_time)}
            </span>
          </div>
        </div>

        {/* Targets Asignados */}
        <div className="space-y-1.5 mb-4">
          <div className="text-xs font-mono text-muted uppercase tracking-wider flex items-center gap-1">
            <Layers size={11} /> Objetivos cubiertos ({item.targets?.length || 0}):
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-16 overflow-hidden">
            {item.targets?.length > 0 ? (
              item.targets.slice(0, 3).map((t, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-md bg-surface-2 border border-border text-xs font-mono text-muted truncate max-w-[200px]"
                >
                  {t.target_type === "all" ? "Toda la organización" : t.target_name || t.target_type}
                </span>
              ))
            ) : (
              <span className="text-xs text-muted italic">Sin objetivos asignados</span>
            )}
            {item.targets?.length > 3 && (
              <span className="px-1.5 py-0.5 rounded-md bg-surface-2 border border-border text-xs font-mono text-muted">
                +{item.targets.length - 3} más
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Footer Details & Action Controls */}
      <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
        {/* Badges de Supresión & Equipo */}
        <div className="flex items-center gap-2 text-xs">
          {item.suppress_notifications && (
            <span title="Alertas silenciadas" className="text-muted hover:text-warn transition-colors">
              <BellOff size={14} />
            </span>
          )}
          {item.exclude_from_sla && (
            <span title="Excluido de SLA" className="text-muted hover:text-ok transition-colors">
              <Shield size={14} />
            </span>
          )}
          {item.responsible_team_name && (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1 bg-surface-2 border border-border text-muted">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: item.responsible_team_color || "rgb(var(--accent))" }}
              />
              {item.responsible_team_name}
            </span>
          )}
        </div>

        {/* Acciones Rápidas */}
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {item.status === "scheduled" && (
            <AdminButton
              capability="maintenance.start"
              type="button"
              disabled={isStarting}
              onClick={() => onStart(item.id)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                isInsideWindow
                  ? "bg-accent text-accent-fg hover:opacity-90"
                  : "bg-accent/15 text-accent hover:bg-accent/25 border border-accent/30"
              }`}
            >
              <Play size={11} /> {isInsideWindow ? "Iniciar ahora" : "Iniciar"}
            </AdminButton>
          )}

          {item.status === "in_progress" && (
            <AdminButton
              capability="maintenance.complete"
              type="button"
              disabled={isCompleting}
              onClick={() => onComplete(item.id)}
              className="px-2.5 py-1 rounded-full text-xs font-semibold bg-accent text-accent-fg hover:opacity-90 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={11} /> Finalizar
            </AdminButton>
          )}

          <button
            type="button"
            onClick={() => onSelect(item)}
            className="p-1.5 rounded-lg bg-surface-2 hover:bg-surface text-muted hover:text-fg border border-border transition-colors cursor-pointer"
            title="Ver detalles"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
