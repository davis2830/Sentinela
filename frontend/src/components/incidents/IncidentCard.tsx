import React from "react";
import type { Incident } from "../../types/incidents";
import PriorityBadge from "../common/PriorityBadge";
import { SelectionCheckbox, StatusPill } from "../common/module";
import { getIncidentStatusMeta } from "./IncidentDetailDrawer";
import IncidentSLABadge from "./IncidentSLABadge";
import {
  formatExactDate,
  formatIncidentDisplayTitle,
  formatIncidentDuration,
  formatUserDateTime,
} from "./incidentFormatters";
import {
  Activity,
  Bell,
  Clock,
  Cpu,
  Flame,
  Globe,
  Layers,
  Lock,
  Maximize2,
  Pencil,
  Plug,
  Server,
  Shield,
  Trash2,
  User,
  UserCheck,
} from "lucide-react";

export interface IncidentCardProps {
  incident: Incident;
  isSelected: boolean;
  onToggleSelect: () => void;
  onClick: () => void;
  onOpenFullPage?: (e: React.MouseEvent) => void;
  onEdit: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}

export default function IncidentCard({
  incident,
  isSelected,
  onToggleSelect,
  onClick,
  onOpenFullPage,
  onEdit,
  onDelete,
}: IncidentCardProps) {
  const getModuleIcon = (targetType?: string) => {
    switch (targetType) {
      case "monitoring":
        return <Globe size={13} className="text-ok" />;
      case "ssl":
        return <Lock size={13} className="text-down" />;
      case "dns":
        return <Activity size={13} className="text-accent" />;
      case "domain":
        return <Globe size={13} className="text-accent" />;
      case "api_check":
        return <Plug size={13} className="text-warn" />;
      case "security_headers":
        return <Shield size={13} className="text-accent" />;
      case "agent_probe":
        return <Cpu size={13} className="text-accent" />;
      default:
        return <Server size={13} className="text-muted" />;
    }
  };

  const extraResponders = Math.max(0, (incident.responders?.length || 0) - 1);
  const statusMeta = getIncidentStatusMeta(incident.status);
  const displayTitle = formatIncidentDisplayTitle(incident.title);

  return (
    <div
      onClick={onClick}
      className={`bg-surface border rounded-2xl p-4 transition-all flex flex-col justify-between group shadow-sm cursor-pointer hover:border-accent/50 ${isSelected
        ? "border-accent bg-accent/[0.04] ring-1 ring-accent/40"
        : incident.priority === "critical" &&
          incident.status !== "resolved" &&
          incident.status !== "closed"
          ? "border-down/50 hover:border-down"
          : "border-border"
        }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <SelectionCheckbox
              checked={isSelected}
              onChange={() => onToggleSelect()}
              label={`Seleccionar ${displayTitle}`}
            />
            <PriorityBadge priority={incident.priority} />
            {incident.priority === "critical" &&
              incident.status !== "resolved" &&
              incident.status !== "closed" && (
                <span className="flex items-center gap-1 text-[11px] text-down font-semibold uppercase tracking-wider">
                  <Flame size={12} /> P1
                </span>
              )}
          </div>
          <StatusPill
            size="xs"
            label={statusMeta.label}
            tone={statusMeta.tone}
            shape={statusMeta.shape}
          />
        </div>

        <h3
          className="font-bold text-fg text-sm group-hover:text-accent transition-colors line-clamp-2 mb-1.5"
          title={incident.title}
        >
          {formatIncidentDisplayTitle(incident.title)}
        </h3>
        <p className="text-xs text-muted line-clamp-2 mb-3 leading-relaxed">
          {incident.description || "Sin descripción adicional registrada."}
        </p>

        <div className="mb-3">
          <IncidentSLABadge sla={incident.sla_summary} compact />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap mb-3">
          {incident.impacted_service && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-2 border border-border text-fg text-[11px] font-medium">
              {getModuleIcon(incident.target_type)}
              <span className="truncate max-w-[160px]">{incident.impacted_service}</span>
            </span>
          )}

          {incident.assigned_to_name ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-accent/10 border border-accent/30 text-accent text-[11px] font-medium">
              <UserCheck size={11} />
              <span className="truncate max-w-[130px]">{incident.assigned_to_name}</span>
              {extraResponders > 0 && <span className="font-mono">+{extraResponders}</span>}
            </span>
          ) : !incident.assigned_team_name ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-2 border border-border text-muted text-[11px]">
              <User size={11} />
              <span>Sin responsable</span>
            </span>
          ) : null}

          {incident.assigned_team_name && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-surface-2 border border-border text-fg">
              <Layers size={11} className="shrink-0 text-muted" />
              <span className="truncate max-w-[120px]">{incident.assigned_team_name}</span>
            </span>
          )}
        </div>

        <div className="space-y-1.5 text-xs bg-surface-2/60 rounded-xl p-2.5 border border-border">
          <div className="flex justify-between">
            <span className="text-muted">Respuesta (MTTA):</span>
            <span className="text-fg font-mono font-semibold">
              {incident.sla_summary?.response.is_implicit
                ? "Implícita"
                : incident.acknowledged_at
                ? formatIncidentDuration(
                  incident.mtta_minutes ?? incident.sla_summary?.response.actual_minutes
                )
                : incident.status === "resolved" || incident.status === "closed"
                ? "Implícita"
                : "Pendiente"}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Duración:</span>
            <span className="text-fg font-mono font-semibold">
              {formatIncidentDuration(incident.duration_minutes)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Alertas vinculadas:</span>
            <span className="text-fg font-mono font-semibold flex items-center gap-1">
              <Bell size={11} className="text-muted" />
              {incident.alerts_count}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-3 pt-2.5 border-t border-border flex items-center justify-between text-xs text-muted">
        <span
          className="flex items-center gap-1 font-mono text-[11px]"
          title={formatExactDate(incident.opened_at)}
        >
          <Clock size={11} />
          {formatUserDateTime(incident.opened_at)}
        </span>

        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {onOpenFullPage && (
            <button
              type="button"
              onClick={onOpenFullPage}
              className="p-1.5 text-muted hover:text-accent hover:bg-accent/10 rounded-full transition-colors cursor-pointer"
              title="Abrir vista completa"
              aria-label="Abrir vista completa"
            >
              <Maximize2 size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            className="p-1.5 text-muted hover:text-accent hover:bg-accent/10 rounded-full transition-colors cursor-pointer"
            title="Editar incidente"
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 text-muted hover:text-down hover:bg-down/10 rounded-full transition-colors cursor-pointer"
            title="Eliminar incidente"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
