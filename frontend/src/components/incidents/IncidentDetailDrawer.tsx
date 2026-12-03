import React, { useEffect, useRef, useState } from "react";
import type {
  Incident,
  IncidentAlert,
  IncidentStatus,
  IncidentTimelineEvent,
} from "../../types/incidents";
import type { Team } from "../../types/users";
import AdminButton from "../common/AdminButton";
import PriorityBadge from "../common/PriorityBadge";
import MemberPicker from "../users/MemberPicker";
import IncidentProbableCauseCard from "./IncidentProbableCauseCard";
import IncidentPostmortemDraftPanel from "./IncidentPostmortemDraftPanel";
import IncidentSLABadge from "./IncidentSLABadge";
import TimelineView from "./TimelineView";
import {
  RelativeTime,
  ResourceDetailDrawer,
  StatusPill,
} from "../common/module";

type StatusTone = React.ComponentProps<typeof StatusPill>["tone"];
type StatusShape = React.ComponentProps<typeof StatusPill>["shape"];
import {
  formatIncidentDuration,
  getModuleLabel,
  getModuleRouteWithTarget,
  NEXT_STATUS_MAP,
} from "./incidentFormatters";
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  User,
  UserCheck,
  Users,
  Wrench,
  XCircle,
} from "lucide-react";

export const LIFECYCLE_STEPS: {
  status: IncidentStatus;
  label: string;
  icon: import("lucide-react").LucideIcon;
}[] = [
  { status: "open", label: "Abierto", icon: AlertOctagon },
  { status: "investigating", label: "Investigando", icon: Search },
  { status: "identified", label: "Identificado", icon: Wrench },
  { status: "mitigated", label: "Mitigado", icon: ShieldAlert },
  { status: "resolved", label: "Resuelto", icon: CheckCircle2 },
  { status: "closed", label: "Cerrado", icon: XCircle },
];

export function getIncidentStatusMeta(status: IncidentStatus): {
  label: string;
  tone: StatusTone;
  shape: StatusShape;
} {
  switch (status) {
    case "open":
      return { label: "Abierto", tone: "danger", shape: "alert" };
    case "investigating":
      return { label: "Investigando", tone: "warning", shape: "clock" };
    case "identified":
      return { label: "Identificado", tone: "warning", shape: "clock" };
    case "mitigated":
      return { label: "Mitigado", tone: "neutral", shape: "check" };
    case "resolved":
      return { label: "Resuelto", tone: "success", shape: "check" };
    case "closed":
      return { label: "Cerrado", tone: "muted", shape: "check" };
  }
}

export interface IncidentDetailDrawerProps {
  incident: Incident | null;
  activeTab: "timeline" | "rca" | "alerts" | "details";
  onTabChange: (tab: "timeline" | "rca" | "alerts" | "details") => void;
  onClose: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  currentStepIndex: number;
  timelineEvents: IncidentTimelineEvent[];
  isLoadingTimeline: boolean;
  linkedAlerts: IncidentAlert[];
  teams: Team[];
  hasNotificationChannels?: boolean;
  noteInput: string;
  onNoteInputChange: (val: string) => void;
  onAddNote: (e: React.FormEvent) => void;
  isAddingNote: boolean;
  rcaRootCause: string;
  onRcaRootCauseChange: (val: string) => void;
  rcaResolutionSummary: string;
  onRcaResolutionSummaryChange: (val: string) => void;
  rcaPreventiveActions: string;
  onRcaPreventiveActionsChange: (val: string) => void;
  onSaveRca: (e: React.FormEvent) => void;
  isSavingRca: boolean;
  assigneeState: string;
  onAssigneeStateChange: (val: string) => void;
  teamAssigneeState: string;
  onTeamAssigneeStateChange: (val: string) => void;
  onSaveAssignee: () => void;
  isSavingAssignee: boolean;
  onStatusChange: (status: IncidentStatus) => void;
  isUpdatingStatus: boolean;
  onAcknowledge?: (incident: Incident) => void;
  isAcknowledging?: boolean;
  onEdit: (incident: Incident) => void;
  onDelete: (incident: Incident) => void;
  getModuleRoute: (targetType?: string, targetId?: string | null) => string | null;
  getModuleIcon: (targetType?: string) => React.ReactNode;
  onNavigate: (path: string) => void;
  onIncidentUpdated?: (updated: Incident) => void;
  peoplePanel?: React.ReactNode;
  timelineFilterActor?: { userId?: string | null; name: string } | null;
  onClearTimelineFilter?: () => void;
}

export default function IncidentDetailDrawer({
  incident,
  activeTab,
  onTabChange,
  onClose,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  timelineEvents,
  isLoadingTimeline,
  linkedAlerts,
  teams,
  hasNotificationChannels = true,
  noteInput,
  onNoteInputChange,
  onAddNote,
  isAddingNote,
  rcaRootCause,
  onRcaRootCauseChange,
  rcaResolutionSummary,
  onRcaResolutionSummaryChange,
  rcaPreventiveActions,
  onRcaPreventiveActionsChange,
  onSaveRca,
  isSavingRca,
  assigneeState,
  onAssigneeStateChange,
  teamAssigneeState,
  onTeamAssigneeStateChange,
  onSaveAssignee,
  isSavingAssignee,
  onStatusChange,
  isUpdatingStatus,
  onAcknowledge,
  isAcknowledging = false,
  onEdit,
  onDelete,
  getModuleRoute,
  getModuleIcon,
  onNavigate,
  onIncidentUpdated,
  peoplePanel,
  timelineFilterActor,
  onClearTimelineFilter,
}: IncidentDetailDrawerProps) {
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeMenus = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setStatusMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", closeOnEsc);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", closeOnEsc);
    };
  }, []);

  if (!incident) return null;

  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const needsAck = !isTerminal && !incident.acknowledged_at;
  const nextStatus = NEXT_STATUS_MAP[incident.status];
  const sla = incident.sla_summary;
  const moduleRoute =
    getModuleRoute(incident.target_type, incident.target_id) ||
    getModuleRouteWithTarget(incident.target_type, incident.target_id);

  const tabs: {
    id: "timeline" | "rca" | "alerts" | "details";
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: "timeline", label: "Bitácora", icon: <Clock size={13} /> },
    { id: "details", label: "Equipo y SLA", icon: <Users size={13} /> },
    { id: "rca", label: "RCA", icon: <FileText size={13} /> },
    { id: "alerts", label: `Alertas (${incident.alerts_count || 0})`, icon: <Bell size={13} /> },
  ];

  const handleQuickAcknowledge = () => {
    if (onAcknowledge) {
      onAcknowledge(incident);
    } else {
      onStatusChange("investigating");
    }
  };

  return (
    <ResourceDetailDrawer
      focusKey={incident.id}
      ariaLabel={`Detalle de incidente ${incident.title}`}
      title={incident.title}
      titleBadge={<PriorityBadge priority={incident.priority} />}
      status={getIncidentStatusMeta(incident.status)}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Incidente anterior"
      nextLabel="Siguiente incidente"
      onClose={onClose}
      headerExtra={
        <div className="space-y-2.5">
          {/* Row 2: Compact metadata line + Status action menu */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-muted min-w-0">
              <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                <Clock size={11} aria-hidden="true" />
                <RelativeTime value={incident.opened_at} />
              </span>
              <span className="inline-flex items-center gap-1 truncate max-w-[160px]">
                <User size={11} className="text-accent shrink-0" aria-hidden="true" />
                <span className="text-fg font-medium truncate">
                  {incident.assigned_to_name || "Sin responsable"}
                </span>
              </span>
              {incident.assigned_team_name && (
                <span className="inline-flex items-center gap-1 truncate max-w-[130px]">
                  <Layers size={11} className="text-muted shrink-0" aria-hidden="true" />
                  <span className="truncate">{incident.assigned_team_name}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                {getModuleIcon(incident.target_type)}
                {moduleRoute ? (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(moduleRoute);
                      onClose();
                    }}
                    className="text-fg hover:text-accent hover:underline truncate inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span className="truncate">
                      {incident.impacted_service || getModuleLabel(incident.target_type)}
                    </span>
                    <ExternalLink size={10} className="shrink-0" />
                  </button>
                ) : (
                  <span className="truncate">
                    {incident.impacted_service || getModuleLabel(incident.target_type)}
                  </span>
                )}
              </span>
              <span className="font-mono text-[11px] text-fg" aria-live="off">
                {formatIncidentDuration(incident.duration_minutes)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {needsAck && (
                <AdminButton
                  capability="incidents.update"
                  type="button"
                  disabled={isAcknowledging || isUpdatingStatus}
                  onClick={handleQuickAcknowledge}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent text-accent-fg font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer !min-h-0"
                >
                  {isAcknowledging ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Check size={12} />
                  )}
                  <span>Reconocer</span>
                </AdminButton>
              )}

              <div ref={statusMenuRef} className="relative">
                <AdminButton
                  capability="incidents.update"
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => setStatusMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border-input bg-surface-2 text-fg hover:border-accent text-xs font-medium cursor-pointer !min-h-0"
                >
                  {isUpdatingStatus ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <span>Cambiar estado</span>
                  )}
                  <ChevronDown size={12} />
                </AdminButton>

                {statusMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-48 bg-surface border border-border rounded-xl shadow-xl p-1 z-50">
                    {LIFECYCLE_STEPS.map((step) => {
                      const Icon = step.icon;
                      const isCurrent = step.status === incident.status;
                      const isNext = step.status === nextStatus;
                      return (
                        <button
                          key={step.status}
                          type="button"
                          disabled={isCurrent || isUpdatingStatus}
                          onClick={() => {
                            setStatusMenuOpen(false);
                            onStatusChange(step.status);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:cursor-default ${
                            isCurrent
                              ? "bg-surface-2 text-muted font-semibold"
                              : isNext
                              ? "bg-accent/15 text-accent font-semibold hover:bg-accent/20"
                              : "text-fg hover:bg-surface-2"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Icon size={13} />
                            <span>{step.label}</span>
                          </span>
                          {isCurrent && <Check size={12} />}
                          {isNext && !isCurrent && (
                            <span className="text-[10px] font-mono">siguiente</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Underline tabs */}
          <div
            role="tablist"
            className="flex items-center gap-1 border-b border-border -mb-3 overflow-x-auto"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={isActive}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-t ${
                    isActive
                      ? "border-accent text-accent font-semibold"
                      : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AdminButton
              capability="incidents.update"
              type="button"
              onClick={() => onEdit(incident)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-border-input bg-surface-2 text-fg hover:border-accent rounded-lg text-xs font-medium cursor-pointer"
            >
              <Pencil size={13} />
              <span>Editar</span>
            </AdminButton>

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                aria-label="Más acciones"
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="p-1.5 rounded-lg border border-border-input bg-surface-2 text-muted hover:text-fg hover:border-accent cursor-pointer"
              >
                <MoreHorizontal size={15} />
              </button>
              {moreMenuOpen && (
                <div className="absolute left-0 bottom-full mb-1.5 w-44 bg-surface border border-border rounded-xl shadow-xl p-1 z-50">
                  <AdminButton
                    capability="incidents.delete"
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onDelete(incident);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs text-down hover:bg-down/10 flex items-center gap-2 font-medium cursor-pointer !justify-start"
                  >
                    <Trash2 size={13} />
                    <span>Eliminar incidente</span>
                  </AdminButton>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-fg text-xs font-medium cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      {/* Top SLA Verdict & Milestones strip */}
      <div className="mb-4 space-y-2.5">
        {!hasNotificationChannels && (
          <div className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-warn font-medium">
              <AlertTriangle size={13} className="shrink-0" />
              <span>Nadie será notificado de este incidente</span>
            </span>
            <button
              type="button"
              onClick={() => {
                onNavigate("/notifications");
                onClose();
              }}
              className="text-accent font-semibold hover:underline shrink-0 cursor-pointer"
            >
              Agregar destino
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-border bg-surface-2/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <IncidentSLABadge sla={sla} compact={false} />
            <div className="flex items-center gap-2 text-[11px] text-muted font-mono">
              {incident.reopened_count ? (
                <span className="px-1.5 py-0.5 rounded bg-warn/15 text-warn border border-warn/30">
                  Reabierto ×{incident.reopened_count}
                </span>
              ) : null}
              {incident.closed_by_system && (
                <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
                  Cerrado por sistema
                </span>
              )}
              {sla?.is_paused && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
                  <PauseCircle size={11} />
                  En mantenimiento
                </span>
              )}
            </div>
          </div>

          {/* 4 compact milestone meters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-border bg-surface p-2">
              <div className="text-[11px] text-muted">Apertura</div>
              <div className="font-mono text-fg font-semibold mt-0.5 truncate">
                {new Date(incident.opened_at).toLocaleTimeString("es-ES", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>
              <div className="text-[10px] text-muted truncate">
                {new Date(incident.opened_at).toLocaleDateString("es-ES")}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-2">
              <div className="text-[11px] text-muted">Respuesta (MTTA)</div>
              <div
                aria-live="off"
                className={`font-mono font-semibold mt-0.5 truncate ${
                  sla?.response.status === "breached"
                    ? "text-down"
                    : sla?.response.status === "at_risk"
                    ? "text-warn"
                    : sla?.response.status === "met"
                    ? "text-ok"
                    : "text-fg"
                }`}
              >
                {incident.acknowledged_at
                  ? formatIncidentDuration(sla?.response.actual_minutes)
                  : "Pendiente"}
              </div>
              <div className="text-[10px] text-muted truncate">
                Meta: {formatIncidentDuration(sla?.response.target_minutes)}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-2">
              <div className="text-[11px] text-muted">Mitigación</div>
              <div className="font-mono text-fg font-semibold mt-0.5 truncate">
                {incident.mitigated_at
                  ? new Date(incident.mitigated_at).toLocaleTimeString("es-ES", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
              </div>
              <div className="text-[10px] text-muted truncate">
                {incident.mitigated_at ? "Contención aplicada" : "Hito intermedio"}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-2">
              <div className="text-[11px] text-muted">Resolución (MTTR)</div>
              <div
                aria-live="off"
                className={`font-mono font-semibold mt-0.5 truncate ${
                  sla?.resolution.status === "breached"
                    ? "text-down"
                    : sla?.resolution.status === "at_risk"
                    ? "text-warn"
                    : sla?.resolution.status === "met"
                    ? "text-ok"
                    : "text-fg"
                }`}
              >
                {isTerminal
                  ? formatIncidentDuration(sla?.resolution.actual_minutes)
                  : "En curso"}
              </div>
              <div className="text-[10px] text-muted truncate">
                Meta: {formatIncidentDuration(sla?.resolution.target_minutes)}
              </div>
            </div>
          </div>
        </div>

        <IncidentProbableCauseCard
          incident={incident}
          onNavigate={onNavigate}
          onIncidentUpdated={onIncidentUpdated}
        />
      </div>

      {/* TAB 1: Bitácora */}
      {activeTab === "timeline" && (
        <div className="space-y-4">
          {incident.description && (
            <div className="rounded-2xl border border-border bg-surface-2/40 p-3 text-xs text-fg whitespace-pre-wrap leading-relaxed">
              {incident.description}
            </div>
          )}

          <div className="bg-surface-2/60 border border-border rounded-2xl p-3.5">
            <h4 className="text-xs font-semibold text-muted mb-2 flex items-center gap-1.5">
              <MessageSquare size={13} className="text-accent" />
              Agregar nota de bitácora
            </h4>
            <form onSubmit={onAddNote} className="space-y-2">
              <textarea
                rows={2}
                required
                placeholder="Escribe un avance técnico, mitigación o diagnóstico..."
                value={noteInput}
                onChange={(e) => onNoteInputChange(e.target.value)}
                className="w-full bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
              />
              <AdminButton
                capability="incidents.update"
                type="submit"
                disabled={isAddingNote || !noteInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-accent text-accent-fg font-semibold rounded-lg text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {isAddingNote ? (
                  <Loader2 className="animate-spin" size={13} />
                ) : (
                  <Check size={13} />
                )}
                Publicar nota
              </AdminButton>
            </form>
          </div>

          {isLoadingTimeline ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="animate-spin text-accent" size={22} />
            </div>
          ) : (
            <TimelineView
              events={timelineEvents}
              filterActor={timelineFilterActor}
              onClearFilter={onClearTimelineFilter}
            />
          )}
        </div>
      )}

      {/* TAB 2: Equipo y SLA */}
      {activeTab === "details" && (
        <div className="space-y-4 text-xs">
          {peoplePanel ?? (
            <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3">
              <h4 className="font-semibold text-fg flex items-center gap-1.5">
                <UserCheck size={14} className="text-accent" />
                Responsable y equipo
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-muted mb-1 flex items-center gap-1">
                    <User size={12} className="text-accent" /> Responsable
                  </label>
                  <MemberPicker value={assigneeState} onChange={onAssigneeStateChange} />
                </div>
                <div>
                  <label className="block font-medium text-muted mb-1 flex items-center gap-1">
                    <Layers size={12} className="text-accent" /> Equipo
                  </label>
                  <select
                    value={teamAssigneeState}
                    onChange={(e) => onTeamAssigneeStateChange(e.target.value)}
                    className="w-full bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <option value="">-- Sin equipo --</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <AdminButton
                  capability="incidents.update"
                  type="button"
                  onClick={onSaveAssignee}
                  disabled={isSavingAssignee}
                  className="px-4 py-1.5 bg-accent hover:opacity-90 text-accent-fg font-semibold rounded-lg text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSavingAssignee ? (
                    <Loader2 className="animate-spin" size={13} />
                  ) : (
                    <Check size={13} />
                  )}
                  Guardar asignaciones
                </AdminButton>
              </div>
            </div>
          )}

          {/* Linked service */}
          <div className="bg-surface-2/60 border border-border rounded-2xl p-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Server size={15} className="text-accent shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-fg truncate">
                  {incident.impacted_service || "Infraestructura general"}
                </div>
                <div className="text-[11px] text-muted">
                  Módulo: {getModuleLabel(incident.target_type)}
                </div>
              </div>
            </div>
            {moduleRoute && (
              <button
                type="button"
                onClick={() => {
                  onNavigate(moduleRoute);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-surface border border-border-input hover:border-accent text-muted hover:text-accent rounded-lg text-xs font-medium shrink-0 cursor-pointer"
              >
                <span>Ver recurso</span>
                <ExternalLink size={11} />
              </button>
            )}
          </div>

          {/* SLA policy & timestamps detail */}
          <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold text-fg flex items-center gap-1.5">
                <Clock size={14} className="text-accent" />
                Detalle de SLA e hitos
              </h4>
              {sla?.paused_seconds ? (
                <span className="text-[11px] font-mono text-muted">
                  Pausado: {formatIncidentDuration(sla.paused_seconds / 60)}
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="p-2.5 bg-surface rounded-xl border border-border">
                <span className="text-muted font-sans block">Límite de respuesta</span>
                <span className="text-fg font-semibold">
                  {sla?.response.due_at
                    ? new Date(sla.response.due_at).toLocaleString("es-ES")
                    : "—"}
                </span>
              </div>
              <div className="p-2.5 bg-surface rounded-xl border border-border">
                <span className="text-muted font-sans block">Límite de resolución</span>
                <span className="text-fg font-semibold">
                  {sla?.resolution.due_at
                    ? new Date(sla.resolution.due_at).toLocaleString("es-ES")
                    : "—"}
                </span>
              </div>
              <div className="p-2.5 bg-surface rounded-xl border border-border">
                <span className="text-muted font-sans block">Reconocido</span>
                <span className="text-fg font-semibold">
                  {incident.acknowledged_at
                    ? new Date(incident.acknowledged_at).toLocaleString("es-ES")
                    : "Pendiente"}
                </span>
              </div>
              <div className="p-2.5 bg-surface rounded-xl border border-border">
                <span className="text-muted font-sans block">Resuelto / Cerrado</span>
                <span className="text-fg font-semibold">
                  {incident.resolved_at
                    ? new Date(incident.resolved_at).toLocaleString("es-ES")
                    : incident.closed_at
                    ? new Date(incident.closed_at).toLocaleString("es-ES")
                    : "En curso"}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RCA & Postmortem */}
      {activeTab === "rca" && (
        <div className="space-y-4">
          <IncidentPostmortemDraftPanel
            incidentId={incident.id}
            onApplyToRca={(draft) => {
              onRcaRootCauseChange(draft.root_cause);
              onRcaResolutionSummaryChange(draft.resolution_summary);
              onRcaPreventiveActionsChange(draft.preventive_actions);
            }}
          />

          <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-fg flex items-center gap-1.5">
                <FileText size={14} className="text-accent" />
                Análisis de Causa Raíz (RCA)
              </h4>
              {incident.root_cause && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-ok/15 text-ok border border-ok/30">
                  Documentado
                </span>
              )}
            </div>
            <form onSubmit={onSaveRca} className="space-y-3">
              <div>
                <label className="block font-semibold text-muted mb-1">Causa raíz</label>
                <textarea
                  rows={3}
                  value={rcaRootCause}
                  onChange={(e) => onRcaRootCauseChange(e.target.value)}
                  placeholder="Describe la causa técnica identificada..."
                  className="w-full bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-muted mb-1">
                  Resumen de resolución
                </label>
                <textarea
                  rows={3}
                  value={rcaResolutionSummary}
                  onChange={(e) => onRcaResolutionSummaryChange(e.target.value)}
                  placeholder="Acciones de mitigación ejecutadas..."
                  className="w-full bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-muted mb-1">
                  Acciones preventivas
                </label>
                <textarea
                  rows={3}
                  value={rcaPreventiveActions}
                  onChange={(e) => onRcaPreventiveActionsChange(e.target.value)}
                  placeholder="Compromisos para evitar recurrencia..."
                  className="w-full bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
                />
              </div>
              <div className="flex justify-end">
                <AdminButton
                  capability="incidents.update"
                  type="submit"
                  disabled={isSavingRca || !rcaRootCause.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-accent hover:opacity-90 text-accent-fg font-semibold rounded-lg text-xs disabled:opacity-50 cursor-pointer"
                >
                  {isSavingRca ? (
                    <Loader2 className="animate-spin" size={13} />
                  ) : (
                    <Check size={13} />
                  )}
                  Guardar RCA
                </AdminButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: Linked alerts */}
      {activeTab === "alerts" && (
        <div className="space-y-2.5 text-xs">
          {linkedAlerts.length > 0 ? (
            linkedAlerts.map((la) => (
              <div
                key={la.id}
                className="p-3 bg-surface-2/60 border border-border rounded-2xl flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-down/10 border border-down/20 text-down shrink-0">
                    <Bell size={13} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-fg block truncate">
                      {la.alert_title}
                    </span>
                    <div className="text-[11px] text-muted font-mono mt-0.5">
                      Vinculada <RelativeTime value={la.added_at} />
                    </div>
                  </div>
                </div>
                <StatusPill
                  size="xs"
                  label={
                    la.alert_status === "resolved"
                      ? "Resuelta"
                      : la.alert_status === "acknowledged"
                      ? "Reconocida"
                      : "Activa"
                  }
                  tone={
                    la.alert_status === "resolved"
                      ? "success"
                      : la.alert_status === "acknowledged"
                      ? "warning"
                      : "danger"
                  }
                  shape={la.alert_status === "resolved" ? "check" : "alert"}
                />
              </div>
            ))
          ) : (
            <div className="bg-surface-2/40 border border-border rounded-2xl p-8 text-center text-muted">
              <Bell size={20} className="mx-auto mb-2 opacity-50" />
              No hay alertas vinculadas a este incidente.
            </div>
          )}
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
