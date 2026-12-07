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
import { RelativeTime, ResourceDetailDrawer } from "../common/module";
import {
  formatIncidentDisplayTitle,
  getModuleLabel,
  getModuleRouteWithTarget,
} from "./incidentFormatters";
import {
  getIncidentStatusMeta,
  LIFECYCLE_STEPS,
} from "./incidentMeta";
import IncidentStatusActions, {
  IncidentTerminalConfirmBar,
} from "./IncidentStatusActions";
import IncidentSLACard, { IncidentSLATimelineCard } from "./IncidentSLACard";
import IncidentLinkedServiceCard from "./IncidentLinkedServiceCard";
import IncidentTimelineSection from "./IncidentTimelineSection";
import IncidentRCASection from "./IncidentRCASection";
import IncidentAlertsSection from "./IncidentAlertsSection";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  Users,
} from "lucide-react";

export { getIncidentStatusMeta, LIFECYCLE_STEPS };

export interface IncidentDetailDrawerProps {
  incident: Incident | null;
  activeTab: "timeline" | "rca" | "alerts" | "details";
  onTabChange: (tab: "timeline" | "rca" | "alerts" | "details") => void;
  onClose: () => void;
  onOpenFullPage?: () => void;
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
  onAddNote: (e: React.FormEvent, images?: File[]) => void;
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
  onStatusChange: (status: IncidentStatus, resolutionSummary?: string) => void;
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
  onOpenFullPage,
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [pendingTerminalStatus, setPendingTerminalStatus] = useState<
    "resolved" | "closed" | null
  >(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPendingTerminalStatus(null);
    setResolutionNote("");
    setMoreMenuOpen(false);
  }, [incident?.id]);

  useEffect(() => {
    const closeMenu = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEsc);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEsc);
    };
  }, []);

  if (!incident) return null;

  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const showNoChannelsNotice = !isTerminal && !hasNotificationChannels;
  const displayTitle = formatIncidentDisplayTitle(incident.title);
  const pc = incident.probable_cause;
  const pcSignals = pc?.signals ?? [];
  const hasPcEvidence =
    Boolean(pc?.summary && pc.confidence !== "none") || pcSignals.length > 0;
  const pcChipLabel = pcSignals[0]?.title || pc?.summary || "";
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

  const handleRequestTerminalStatus = (targetStatus: "resolved" | "closed") => {
    setPendingTerminalStatus(targetStatus);
    setResolutionNote(rcaResolutionSummary || incident.resolution_summary || "");
  };

  const handleConfirmTerminalStatus = () => {
    if (!pendingTerminalStatus) return;
    onStatusChange(pendingTerminalStatus, resolutionNote);
    setPendingTerminalStatus(null);
  };

  return (
    <ResourceDetailDrawer
      focusKey={incident.id}
      ariaLabel={`Detalle de incidente ${displayTitle}`}
      title={displayTitle}
      titleBadge={<PriorityBadge priority={incident.priority} />}
      status={getIncidentStatusMeta(incident.status)}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Incidente anterior"
      nextLabel="Siguiente incidente"
      expandable={!onOpenFullPage}
      onOpenFullPage={onOpenFullPage}
      fullPageLabel="Abrir vista completa"
      onClose={onClose}
      headerExtra={
        <div className="space-y-2">
          {/* Row 1: Compact metadata line + Status actions */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-muted min-w-0">
              <span className="inline-flex items-center gap-1 text-[11px]">
                <Clock size={11} aria-hidden="true" />
                <span>
                  Abierto <RelativeTime value={incident.opened_at} />
                </span>
              </span>
              <span className="inline-flex items-center gap-1 truncate max-w-[160px]">
                <User size={11} className="text-muted shrink-0" aria-hidden="true" />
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
            </div>

            <IncidentStatusActions
              incident={incident}
              isUpdatingStatus={isUpdatingStatus}
              isAcknowledging={isAcknowledging}
              onAcknowledge={onAcknowledge}
              onStatusChange={(next) => {
                setPendingTerminalStatus(null);
                onStatusChange(next);
              }}
              onRequestTerminalStatus={handleRequestTerminalStatus}
            />
          </div>

          {/* Row 2: Slim contextual notices (active-only no channels + probable cause chip) */}
          {(showNoChannelsNotice || hasPcEvidence) && (
            <div className="flex items-center gap-2 flex-wrap text-[11px]">
              {showNoChannelsNotice && (
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-warn/30 bg-warn/10 text-warn">
                  <AlertTriangle size={12} className="shrink-0" aria-hidden="true" />
                  <span className="font-medium">Nadie será notificado</span>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate("/notifications");
                      onClose();
                    }}
                    className="text-accent font-semibold hover:underline cursor-pointer"
                  >
                    Agregar destino
                  </button>
                </div>
              )}

              {hasPcEvidence && (
                <button
                  type="button"
                  onClick={() => onTabChange("rca")}
                  title="Ver detalle de causa probable en la pestaña RCA"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-surface-2 text-fg hover:border-accent transition-colors max-w-full cursor-pointer"
                >
                  <Sparkles size={11} className="text-accent shrink-0" aria-hidden="true" />
                  <span className="text-muted shrink-0">Causa probable ·</span>
                  <span className="font-medium truncate max-w-[240px]">
                    {pcChipLabel}
                  </span>
                  <ArrowUpRight size={11} className="text-muted shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Row 3: Compact SLA verdict + 4 milestones */}
          <IncidentSLACard incident={incident} variant="compact" />

          {/* Inline confirmation bar for Resolve / Close */}
          {pendingTerminalStatus && (
            <IncidentTerminalConfirmBar
              pendingStatus={pendingTerminalStatus}
              resolutionNote={resolutionNote}
              onResolutionNoteChange={setResolutionNote}
              isSubmitting={isUpdatingStatus}
              onCancel={() => setPendingTerminalStatus(null)}
              onConfirm={handleConfirmTerminalStatus}
            />
          )}

          {/* Pure underline tabs */}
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
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.blur();
                    onTabChange(tab.id);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap border-0 border-b-2 bg-transparent transition-colors cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-accent ${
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
        <div className="flex items-center justify-between gap-2 font-sans">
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

          <div className="flex items-center gap-2">
            {onOpenFullPage && (
              <button
                type="button"
                onClick={onOpenFullPage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent text-xs font-medium cursor-pointer transition-colors"
              >
                <Maximize2 size={12} aria-hidden="true" />
                <span>Vista completa</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-fg text-xs font-medium cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      }
    >
      {/* TAB 1: Bitácora */}
      {activeTab === "timeline" && (
        <IncidentTimelineSection
          incident={incident}
          timelineEvents={timelineEvents}
          isLoadingTimeline={isLoadingTimeline}
          noteInput={noteInput}
          onNoteInputChange={onNoteInputChange}
          onAddNote={onAddNote}
          isAddingNote={isAddingNote}
          timelineFilterActor={timelineFilterActor}
          onClearTimelineFilter={onClearTimelineFilter}
        />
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

          <IncidentLinkedServiceCard
            incident={incident}
            onNavigate={onNavigate}
            onAfterNavigate={onClose}
            getModuleRoute={getModuleRoute}
          />

          <IncidentSLATimelineCard incident={incident} />
        </div>
      )}

      {/* TAB 3: RCA & Postmortem */}
      {activeTab === "rca" && (
        <IncidentRCASection
          incident={incident}
          rcaRootCause={rcaRootCause}
          onRcaRootCauseChange={onRcaRootCauseChange}
          rcaResolutionSummary={rcaResolutionSummary}
          onRcaResolutionSummaryChange={onRcaResolutionSummaryChange}
          rcaPreventiveActions={rcaPreventiveActions}
          onRcaPreventiveActionsChange={onRcaPreventiveActionsChange}
          onSaveRca={onSaveRca}
          isSavingRca={isSavingRca}
          onNavigate={onNavigate}
          onIncidentUpdated={onIncidentUpdated}
        />
      )}

      {/* TAB 4: Linked alerts */}
      {activeTab === "alerts" && (
        <IncidentAlertsSection
          linkedAlerts={linkedAlerts}
          onNavigate={onNavigate}
          onAfterNavigate={onClose}
        />
      )}
    </ResourceDetailDrawer>
  );
}
