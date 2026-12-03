import React from "react";
import type {
  Incident,
  IncidentAlert,
  IncidentStatus,
  IncidentTimelineEvent,
} from "../../types/incidents";
import type { Team } from "../../types/users";
import MemberPicker from "../users/MemberPicker";
import PriorityBadge from "../common/PriorityBadge";
import AdminButton from "../common/AdminButton";
import TimelineView from "./TimelineView";
import IncidentProbableCauseCard from "./IncidentProbableCauseCard";
import IncidentPostmortemDraftPanel from "./IncidentPostmortemDraftPanel";
import {
  RelativeTime,
  ResourceDetailDrawer,
  StatusPill,
  type StatusIconShape,
  type StatusTone,
} from "../common/module";
import {
  Activity,
  AlertOctagon,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  MessageSquare,
  Pencil,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  User,
  UserCheck,
  Wrench,
  XCircle,
} from "lucide-react";

const LIFECYCLE_STEPS: {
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
  shape: StatusIconShape;
} {
  switch (status) {
    case "open":
      return { label: "Abierto", tone: "danger", shape: "error" };
    case "investigating":
      return { label: "Investigando", tone: "warning", shape: "alert" };
    case "identified":
      return { label: "Identificado", tone: "warning", shape: "clock" };
    case "mitigated":
      return { label: "Mitigado", tone: "neutral", shape: "clock" };
    case "resolved":
      return { label: "Resuelto", tone: "success", shape: "check" };
    case "closed":
      return { label: "Cerrado", tone: "muted", shape: "check" };
    default:
      return { label: status, tone: "neutral", shape: "unknown" };
  }
}

export interface IncidentDetailDrawerProps {
  incident: Incident | null;
  activeTab: "timeline" | "rca" | "alerts" | "details";
  onTabChange: (tab: "timeline" | "rca" | "alerts" | "details") => void;
  onClose: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  currentStepIndex: number;
  timelineEvents: IncidentTimelineEvent[];
  isLoadingTimeline: boolean;
  linkedAlerts: IncidentAlert[];
  teams: Team[];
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
  onEdit: (incident: Incident) => void;
  onDelete: (incident: Incident) => void;
  getModuleRoute: (targetType?: string) => string | null;
  getModuleIcon: (targetType?: string) => React.ReactNode;
  onNavigate: (route: string) => void;
  onIncidentUpdated?: (incident: Incident) => void;
}

export default function IncidentDetailDrawer({
  incident,
  activeTab,
  onTabChange,
  onClose,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  currentStepIndex,
  timelineEvents,
  isLoadingTimeline,
  linkedAlerts,
  teams,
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
  onEdit,
  onDelete,
  getModuleRoute,
  getModuleIcon,
  onNavigate,
  onIncidentUpdated,
}: IncidentDetailDrawerProps) {
  if (!incident) return null;

  const tabs: {
    id: "timeline" | "rca" | "alerts" | "details";
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: "timeline", label: "Bitácora", icon: <Clock size={13} /> },
    { id: "rca", label: "RCA", icon: <FileText size={13} /> },
    { id: "alerts", label: `Alertas (${incident.alerts_count || 0})`, icon: <Bell size={13} /> },
    { id: "details", label: "Asignación & Hitos", icon: <UserCheck size={13} /> },
  ];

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
        <div className="space-y-3">
          {incident.description && (
            <p className="text-xs text-text-muted line-clamp-2">{incident.description}</p>
          )}
          <div className="flex items-center gap-1 border-t border-border-base/60 pt-2 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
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
            <AdminButton
              capability="incidents.update"
              type="button"
              onClick={() => onEdit(incident)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-border-base bg-bg-dark text-text-main hover:border-border-accent rounded-lg text-xs font-medium cursor-pointer"
            >
              <Pencil size={13} />
              <span>Editar</span>
            </AdminButton>
            <AdminButton
              capability="incidents.delete"
              type="button"
              onClick={() => onDelete(incident)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-down/10 border border-down/30 text-down hover:bg-down/20 rounded-lg text-xs font-medium cursor-pointer"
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
      {/* Lifecycle stepper always visible at top of body */}
      <div className="mb-5 space-y-3">
        <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-3.5">
          <div className="text-xs font-semibold text-text-dim mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Activity size={13} className="text-accent-green" />
              Ciclo de vida
            </span>
            {incident.duration_minutes > 0 && (
              <span className="font-mono text-sky-400">
                Duración: {incident.duration_minutes}m
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {LIFECYCLE_STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isCurrent = step.status === incident.status;
              const isPast = idx <= currentStepIndex;
              return (
                <AdminButton
                  key={step.status}
                  capability="incidents.update"
                  type="button"
                  onClick={() => onStatusChange(step.status)}
                  disabled={isUpdatingStatus}
                  className={`p-1.5 rounded-xl border text-[11px] font-medium flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    isCurrent
                      ? "bg-accent-green/15 border-accent-green text-accent-green font-semibold"
                      : isPast
                      ? "bg-bg-card border-border-base text-text-main hover:border-accent-green/50"
                      : "bg-bg-dark border-border-base/50 text-text-dim hover:text-text-muted"
                  }`}
                >
                  <Icon size={13} className={isCurrent ? "text-accent-green" : "text-text-dim"} />
                  <span className="truncate w-full text-center">{step.label}</span>
                </AdminButton>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="bg-bg-dark/70 border border-border-base/70 rounded-xl p-2.5">
            <div className="text-[11px] text-text-dim">Apertura</div>
            <div className="font-mono text-text-main mt-0.5 truncate">
              <RelativeTime value={incident.opened_at} />
            </div>
          </div>
          <div className="bg-bg-dark/70 border border-border-base/70 rounded-xl p-2.5">
            <div className="text-[11px] text-text-dim">Responsable</div>
            <div className="font-semibold text-sky-400 mt-0.5 truncate">
              {incident.assigned_to_name || "Sin asignar"}
            </div>
          </div>
          <div className="bg-bg-dark/70 border border-border-base/70 rounded-xl p-2.5">
            <div className="text-[11px] text-text-dim">Equipo</div>
            <div className="font-semibold text-text-main mt-0.5 truncate">
              {incident.assigned_team_name || "—"}
            </div>
          </div>
          <div className="bg-bg-dark/70 border border-border-base/70 rounded-xl p-2.5">
            <div className="text-[11px] text-text-dim">Servicio</div>
            <div className="font-semibold text-text-main mt-0.5 truncate flex items-center gap-1">
              {getModuleIcon(incident.target_type)}
              <span className="truncate">{incident.impacted_service || "General"}</span>
            </div>
          </div>
        </div>
      </div>

      <IncidentProbableCauseCard
        incident={incident}
        onNavigate={onNavigate}
        onIncidentUpdated={onIncidentUpdated}
      />

      {activeTab === "timeline" && (
        <div className="space-y-5">
          <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-4">
            <h4 className="text-xs font-semibold text-text-muted mb-2.5 flex items-center gap-1.5">
              <MessageSquare size={14} className="text-accent-green" />
              Agregar nota de bitácora
            </h4>
            <form onSubmit={onAddNote} className="space-y-2.5">
              <textarea
                rows={2}
                required
                placeholder="Escribe un avance técnico, mitigación o diagnóstico..."
                value={noteInput}
                onChange={(e) => onNoteInputChange(e.target.value)}
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
              />
              <AdminButton
                capability="incidents.update"
                type="submit"
                disabled={isAddingNote || !noteInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-accent-green text-accent-fg font-semibold rounded-lg text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {isAddingNote ? <Loader2 className="animate-spin" size={13} /> : <Check size={13} />}
                Publicar nota
              </AdminButton>
            </form>
          </div>
          {isLoadingTimeline ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="animate-spin text-accent-green" size={24} />
            </div>
          ) : (
            <TimelineView events={timelineEvents} />
          )}
        </div>
      )}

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
          <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-4 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-text-main flex items-center gap-1.5">
              <FileText size={14} className="text-purple-400" />
              Análisis de Causa Raíz (RCA)
            </h4>
            {incident.root_cause && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/30">
                Documentado
              </span>
            )}
          </div>
          <form onSubmit={onSaveRca} className="space-y-3.5">
            <div>
              <label className="block font-semibold text-text-muted mb-1">Causa raíz</label>
              <textarea
                rows={3}
                value={rcaRootCause}
                onChange={(e) => onRcaRootCauseChange(e.target.value)}
                placeholder="Describe la causa técnica identificada..."
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-text-muted mb-1">
                Resumen de resolución
              </label>
              <textarea
                rows={3}
                value={rcaResolutionSummary}
                onChange={(e) => onRcaResolutionSummaryChange(e.target.value)}
                placeholder="Acciones de mitigación ejecutadas..."
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-text-muted mb-1">
                Acciones preventivas
              </label>
              <textarea
                rows={3}
                value={rcaPreventiveActions}
                onChange={(e) => onRcaPreventiveActionsChange(e.target.value)}
                placeholder="Compromisos para evitar recurrencia..."
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
              />
            </div>
            <div className="flex justify-end">
              <AdminButton
                capability="incidents.update"
                type="submit"
                disabled={isSavingRca || !rcaRootCause.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-accent-fg font-semibold rounded-lg text-xs disabled:opacity-50 cursor-pointer"
              >
                {isSavingRca ? <Loader2 className="animate-spin" size={13} /> : <Check size={13} />}
                Guardar RCA
              </AdminButton>
            </div>
          </form>
        </div>
        </div>
      )}

      {activeTab === "alerts" && (
        <div className="space-y-3 text-xs">
          {linkedAlerts.length > 0 ? (
            linkedAlerts.map((la) => (
              <div
                key={la.id}
                className="p-3.5 bg-bg-dark/80 border border-border-base rounded-2xl flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-down/10 border border-down/20 text-down shrink-0">
                    <Bell size={14} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-text-main block truncate">
                      {la.alert_title}
                    </span>
                    <div className="text-[11px] text-text-dim font-mono mt-0.5">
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
            <div className="bg-bg-dark/50 border border-border-base rounded-2xl p-8 text-center text-text-dim">
              <Bell size={22} className="mx-auto mb-2 opacity-50" />
              No hay alertas vinculadas a este incidente.
            </div>
          )}
        </div>
      )}

      {activeTab === "details" && (
        <div className="space-y-4 text-xs">
          <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-4 space-y-3">
            <h4 className="font-semibold text-text-main flex items-center gap-1.5">
              <UserCheck size={14} className="text-sky-400" />
              Asignación de responsables
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-text-muted mb-1 flex items-center gap-1">
                  <User size={12} className="text-sky-400" /> Operador
                </label>
                <MemberPicker value={assigneeState} onChange={onAssigneeStateChange} />
              </div>
              <div>
                <label className="block font-medium text-text-muted mb-1 flex items-center gap-1">
                  <Layers size={12} className="text-accent-purple" /> Cuadrilla
                </label>
                <select
                  value={teamAssigneeState}
                  onChange={(e) => onTeamAssigneeStateChange(e.target.value)}
                  className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main focus:outline-none focus:border-accent-green cursor-pointer"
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
                className="px-4 py-1.5 bg-sky-500 hover:bg-sky-400 text-accent-fg font-semibold rounded-lg text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isSavingAssignee ? <Loader2 className="animate-spin" size={13} /> : <Check size={13} />}
                Guardar asignaciones
              </AdminButton>
            </div>
          </div>

          <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Server size={15} className="text-ok shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-text-main truncate">
                  {incident.impacted_service || "Infraestructura general"}
                </div>
                <div className="text-[11px] text-text-dim">
                  Módulo: {incident.target_type || "General"}
                </div>
              </div>
            </div>
            {getModuleRoute(incident.target_type) && (
              <button
                type="button"
                onClick={() => {
                  const route = getModuleRoute(incident.target_type);
                  if (route) {
                    onNavigate(route);
                    onClose();
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-bg-card border border-border-base hover:border-accent-green/40 text-text-muted hover:text-accent-green rounded-lg text-xs font-medium shrink-0 cursor-pointer"
              >
                <span>Ir al módulo</span>
                <ExternalLink size={11} />
              </button>
            )}
          </div>

          <div className="bg-bg-dark/80 border border-border-base rounded-2xl p-4 space-y-2.5">
            <h4 className="font-semibold text-text-main flex items-center gap-1.5">
              <Clock size={14} className="text-sky-400" />
              Hitos cronológicos
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono">
              <div className="p-2.5 bg-bg-card rounded-xl border border-border-base/50">
                <span className="text-[11px] text-text-dim font-sans block">Apertura</span>
                <span className="text-text-main font-semibold">
                  {new Date(incident.opened_at).toLocaleString("es-ES")}
                </span>
              </div>
              <div className="p-2.5 bg-bg-card rounded-xl border border-border-base/50">
                <span className="text-[11px] text-text-dim font-sans block">Reconocido (MTTA)</span>
                <span className="text-accent-cyan font-semibold">
                  {incident.acknowledged_at
                    ? new Date(incident.acknowledged_at).toLocaleString("es-ES")
                    : "Pendiente"}
                </span>
              </div>
              <div className="p-2.5 bg-bg-card rounded-xl border border-border-base/50">
                <span className="text-[11px] text-text-dim font-sans block">Mitigación</span>
                <span className="text-accent font-semibold">
                  {incident.mitigated_at
                    ? new Date(incident.mitigated_at).toLocaleString("es-ES")
                    : "Pendiente"}
                </span>
              </div>
              <div className="p-2.5 bg-bg-card rounded-xl border border-border-base/50">
                <span className="text-[11px] text-text-dim font-sans block">Resolución (MTTR)</span>
                <span className="text-accent-green font-semibold">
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
    </ResourceDetailDrawer>
  );
}
