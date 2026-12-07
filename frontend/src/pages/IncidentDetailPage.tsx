import React, { useEffect, useRef, useState } from "react";
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  Clock,
  FileText,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { Incident } from "../types/incidents";
import AdminButton from "../components/common/AdminButton";
import ConfirmDelete from "../components/common/ConfirmDelete";
import PriorityBadge from "../components/common/PriorityBadge";
import { RelativeTime } from "../components/common/module";
import IncidentForm from "../components/incidents/IncidentForm";
import IncidentPeoplePanel from "../components/incidents/IncidentPeoplePanel";
import IncidentProbableCauseCard from "../components/incidents/IncidentProbableCauseCard";
import IncidentStatusActions, {
  IncidentTerminalConfirmBar,
} from "../components/incidents/IncidentStatusActions";
import IncidentSLACard from "../components/incidents/IncidentSLACard";
import IncidentLinkedServiceCard from "../components/incidents/IncidentLinkedServiceCard";
import IncidentTimelineSection from "../components/incidents/IncidentTimelineSection";
import IncidentRCASection from "../components/incidents/IncidentRCASection";
import IncidentAlertsSection from "../components/incidents/IncidentAlertsSection";
import { useIncidentDetail } from "../components/incidents/useIncidentDetail";
import {
  getIncidentStatusMeta,
  LIFECYCLE_STEPS,
} from "../components/incidents/incidentMeta";
import {
  formatIncidentDisplayTitle,
  formatIncidentDuration,
  formatIncidentExactUtc,
  formatIncidentUtcClock,
  getModuleRouteWithTarget,
} from "../components/incidents/incidentFormatters";

type FullPageTab = "timeline" | "rca" | "alerts";

function resolveSafeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/incidents";
  }
  return raw;
}

function parseTabParam(raw: string | null): FullPageTab {
  if (raw === "rca" || raw === "alerts" || raw === "timeline") {
    return raw;
  }
  return "timeline";
}

function getStepTimestamp(incident: Incident, status: string): string | null {
  switch (status) {
    case "open":
      return incident.opened_at || null;
    case "investigating":
      return incident.acknowledged_at || null;
    case "mitigated":
      return incident.mitigated_at || null;
    case "resolved":
      return incident.resolved_at || null;
    case "closed":
      return incident.closed_at || null;
    default:
      return null;
  }
}

function formatCompactUtcClock(iso: string): string {
  return formatIncidentUtcClock(iso);
}

function IncidentDetailPageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Cargando detalle del incidente..."
      className="w-full max-w-[1400px] mx-auto grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start animate-pulse"
    >
      <div className="space-y-4 min-w-0">
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="h-4 w-24 rounded bg-surface-2" />
            <div className="h-4 w-28 rounded bg-surface-2" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="h-6 w-2/3 rounded bg-surface-2" />
            <div className="flex items-center gap-2">
              <div className="h-8 w-36 rounded-lg bg-surface-2" />
              <div className="h-8 w-20 rounded-lg bg-surface-2" />
            </div>
          </div>
          <div className="h-9 rounded-xl bg-surface-2/60" />
        </div>

        <div className="h-80 rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex gap-4 border-b border-border pb-2">
            <div className="h-4 w-20 rounded bg-surface-2" />
            <div className="h-4 w-28 rounded bg-surface-2" />
            <div className="h-4 w-20 rounded bg-surface-2" />
          </div>
          <div className="h-20 rounded-xl bg-surface-2/60" />
          <div className="h-16 rounded-xl bg-surface-2/50" />
        </div>
      </div>

      <div className="space-y-4">
        <div className="h-52 rounded-xl border border-border bg-surface" />
        <div className="h-16 rounded-xl border border-border bg-surface" />
        <div className="h-14 rounded-xl border border-border bg-surface" />
      </div>
      <span className="sr-only">Cargando detalle del incidente...</span>
    </div>
  );
}

export default function IncidentDetailPage() {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const stateIncident =
    (location.state as { incident?: Incident } | null)?.incident ?? null;
  const returnTo = resolveSafeReturnTo(searchParams.get("returnTo"));
  const activeTab = parseTabParam(searchParams.get("tab"));

  const [showEditForm, setShowEditForm] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [pendingTerminalStatus, setPendingTerminalStatus] = useState<
    "resolved" | "closed" | null
  >(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const detail = useIncidentDetail({
    incidentId,
    initialIncident: stateIncident,
    onDeleted: () => {
      setConfirmDeleteOpen(false);
      navigate(returnTo, { replace: true });
    },
  });

  useEffect(() => {
    setPendingTerminalStatus(null);
    setResolutionNote("");
    setMoreMenuOpen(false);
    setDescriptionOpen(false);
  }, [incidentId]);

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

  const handleTabChange = (nextTab: FullPageTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams, { replace: true });
  };

  if (detail.isLoadingIncident) {
    return <IncidentDetailPageSkeleton />;
  }

  if (detail.isIncidentError || !detail.incident) {
    return (
      <div className="w-full max-w-[1400px] mx-auto">
        <div className="rounded-2xl border border-border bg-surface p-8 text-center space-y-4 max-w-lg mx-auto mt-8">
          <div className="w-12 h-12 rounded-2xl bg-down/10 border border-down/30 text-down grid place-items-center mx-auto">
            <AlertOctagon size={22} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-fg">
              No se pudo cargar el incidente
            </h1>
            <p className="text-xs text-muted">
              El incidente no existe, fue eliminado o no pertenece a la organización activa.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => navigate(returnTo)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-input bg-surface-2 text-fg hover:border-accent text-xs font-medium cursor-pointer"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Volver a Incidentes</span>
            </button>
            <button
              type="button"
              onClick={() => void detail.refetchIncident()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const incident = detail.incident;
  const displayTitle = formatIncidentDisplayTitle(incident.title);
  const statusMeta = getIncidentStatusMeta(incident.status);
  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const showNoChannelsNotice = !isTerminal && !detail.hasNotificationChannels;

  // Only surface probable cause above the fold when confidence is high or medium;
  // weak signals stay inside the RCA tab labeled "Hallazgo relacionado".
  const pc = incident.probable_cause;
  const hasStrongPcEvidence =
    Boolean(pc && (pc.confidence === "high" || pc.confidence === "medium")) &&
    (Boolean(pc?.summary) || (pc?.signals?.length ?? 0) > 0);

  const handleRequestTerminalStatus = (targetStatus: "resolved" | "closed") => {
    setPendingTerminalStatus(targetStatus);
    setResolutionNote(detail.rcaResolutionSummary || incident.resolution_summary || "");
  };

  const handleConfirmTerminalStatus = () => {
    if (!pendingTerminalStatus) return;
    detail.handleStatusChange(pendingTerminalStatus, resolutionNote);
    setPendingTerminalStatus(null);
  };

  const tabs: {
    id: FullPageTab;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: "timeline", label: "Bitácora", icon: <Clock size={14} /> },
    { id: "rca", label: "RCA y Postmortem", icon: <FileText size={14} /> },
    {
      id: "alerts",
      label: `Alertas (${incident.alerts_count || 0})`,
      icon: <Bell size={14} />,
    },
  ];

  const descriptionPreview = incident.description
    ? incident.description.replace(/\s+/g, " ").trim()
    : "";

  return (
    <div className="w-full max-w-[1400px] mx-auto pb-10">
      {/* TWO-COLUMN OPERATIONAL WORKSPACE FROM THE TOP EDGE (flush top, uniform gap-4 & rounded-xl) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        {/* LEFT COLUMN: Compact header + Tabs/Timeline aligned at the exact same width */}
        <div className="flex flex-col gap-4 min-w-0">
          <header className="rounded-xl border border-border bg-surface px-4 py-3.5 sm:px-5 space-y-3">
            {/* Row 1: Breadcrumb + inline active-only no-channels pill + opened timestamp */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => navigate(returnTo)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-accent transition-colors cursor-pointer"
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Incidentes</span>
                </button>

                {showNoChannelsNotice && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-warn/30 bg-warn/10 text-warn text-[11px]">
                    <AlertTriangle size={11} className="shrink-0" aria-hidden="true" />
                    <span className="font-medium">Nadie será notificado</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => navigate("/notifications")}
                      className="text-accent font-semibold hover:underline cursor-pointer"
                    >
                      Agregar destino
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-muted font-sans tabular-nums">
                <span title={`Abierto el ${formatIncidentExactUtc(incident.opened_at)}`}>
                  Abierto · <RelativeTime value={incident.opened_at} className="font-sans" />
                </span>
                {isTerminal && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Duración: {formatIncidentDuration(incident.duration_minutes)}</span>
                  </>
                )}
              </div>
            </div>

            {/* Row 2: Title + Priority/Status text + Actions */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="space-y-1.5 min-w-0 flex-1">
                <h1 className="text-base sm:text-lg font-bold text-fg leading-snug break-words">
                  {displayTitle}
                </h1>
                <div className="flex items-center gap-2 flex-wrap">
                  <PriorityBadge priority={incident.priority} />
                  <span className="text-xs font-medium text-muted">
                    · {statusMeta.label}
                  </span>
                  {incident.reopened_count ? (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-sans tabular-nums bg-warn/15 text-warn border border-warn/30">
                      Reabierto ×{incident.reopened_count}
                    </span>
                  ) : null}
                  {incident.closed_by_system && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-sans bg-surface-2 text-muted border border-border">
                      Cerrado por sistema
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <IncidentStatusActions
                  incident={incident}
                  size="md"
                  contextualPrimary
                  isUpdatingStatus={detail.isUpdatingStatus}
                  isAcknowledging={detail.isAcknowledging}
                  onAcknowledge={() => detail.handleAcknowledge()}
                  onStatusChange={(next) => {
                    setPendingTerminalStatus(null);
                    detail.handleStatusChange(next);
                  }}
                  onRequestTerminalStatus={handleRequestTerminalStatus}
                />

                <AdminButton
                  capability="incidents.update"
                  type="button"
                  onClick={() => setShowEditForm(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-border-input bg-surface-2 text-fg hover:border-accent rounded-lg text-xs font-medium cursor-pointer !min-h-0"
                >
                  <Pencil size={13} />
                  <span>Editar</span>
                </AdminButton>

                <div ref={moreMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="Más acciones del incidente"
                    onClick={(e) => {
                      if (e.detail > 0) e.currentTarget.blur();
                      setMoreMenuOpen((v) => !v);
                    }}
                    className="p-1.5 rounded-lg border border-border-input bg-surface-2 text-muted hover:text-fg hover:border-accent cursor-pointer"
                  >
                    <MoreHorizontal size={15} />
                  </button>
                  {moreMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-48 bg-surface border border-border rounded-xl shadow-xl p-1 z-50">
                      <AdminButton
                        capability="incidents.delete"
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setConfirmDeleteOpen(true);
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
            </div>

            {/* Inline resolution/closure confirmation */}
            {pendingTerminalStatus && (
              <IncidentTerminalConfirmBar
                pendingStatus={pendingTerminalStatus}
                resolutionNote={resolutionNote}
                onResolutionNoteChange={setResolutionNote}
                isSubmitting={detail.isUpdatingStatus}
                onCancel={() => setPendingTerminalStatus(null)}
                onConfirm={handleConfirmTerminalStatus}
              />
            )}

            {/* Compact 1-line Lifecycle Stepper (single UTC label, zero line wrapping) */}
            <nav
              aria-label="Ciclo de vida del incidente"
              className="pt-2.5 border-t border-border/60 overflow-x-auto"
            >
              <div className="flex items-center gap-2 min-w-max">
                <ol className="flex items-center gap-1.5 flex-1">
                  {LIFECYCLE_STEPS.map((step, idx) => {
                    const isCompleted = idx < detail.currentStepIndex;
                    const isCurrent = idx === detail.currentStepIndex;
                    const isNextStep = idx === detail.currentStepIndex + 1 && !isTerminal;
                    const isOverdue =
                      incident.sla_summary?.overall_status === "breached" ||
                      incident.sla_summary?.overall_status === "at_risk";
                    const stepTs = getStepTimestamp(incident, step.status);

                    return (
                      <li
                        key={step.status}
                        aria-current={isCurrent ? "step" : undefined}
                        className="flex items-center gap-1.5 flex-1"
                      >
                        <div
                          title={
                            stepTs
                              ? formatIncidentExactUtc(stepTs)
                              : isNextStep
                                ? `Siguiente paso: ${step.label}`
                                : undefined
                          }
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-sans tabular-nums whitespace-nowrap transition-colors ${
                            isCurrent
                              ? "bg-accent/15 text-accent border border-accent/40 font-semibold"
                              : isCompleted
                                ? "text-fg"
                                : isNextStep
                                  ? isOverdue
                                    ? "border border-dashed border-warn/50 bg-warn/5 text-warn font-medium"
                                    : "border border-dashed border-border-input text-fg/90 font-medium"
                                  : "text-muted"
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isCurrent
                                ? "bg-accent"
                                : isCompleted
                                  ? "bg-ok"
                                  : isNextStep && isOverdue
                                    ? "bg-warn"
                                    : "bg-border-input"
                            }`}
                          />
                          {isCompleted && (
                            <Check size={11} className="text-ok shrink-0 -ml-0.5" aria-hidden="true" />
                          )}
                          <span>{step.label}</span>
                          {stepTs && (
                            <span className="text-[11px] text-muted">
                              {formatCompactUtcClock(stepTs)}
                            </span>
                          )}
                        </div>
                        {idx < LIFECYCLE_STEPS.length - 1 && (
                          <span
                            aria-hidden="true"
                            className={`h-px flex-1 min-w-[10px] ${
                              idx < detail.currentStepIndex ? "bg-ok/40" : "bg-border"
                            }`}
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
                <span className="text-[11px] text-muted font-sans pl-1 shrink-0">
                  UTC
                </span>
              </div>
            </nav>
          </header>

          {/* Strong probable cause only (high/medium confidence) */}
          {hasStrongPcEvidence && (
            <IncidentProbableCauseCard
              incident={incident}
              onNavigate={navigate}
              onIncidentUpdated={detail.applyIncidentUpdate}
            />
          )}

          {/* URL-synced operational tabs right in the first fold */}
          <section className="rounded-xl border border-border bg-surface overflow-hidden">
            <div
              role="tablist"
              aria-label="Secciones del incidente"
              className="flex items-center gap-1 border-b border-border px-4 pt-1.5 overflow-x-auto bg-surface-2/25"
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
                      handleTabChange(tab.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-0 border-b-2 bg-transparent transition-colors cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-accent ${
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

            <div className="p-4 sm:p-5 space-y-4">
              {/* Collapsible description inside Timeline tab so note + events stay above the fold */}
              {activeTab === "timeline" && incident.description && (
                <div className="rounded-xl border border-border/80 bg-surface-2/35 text-xs overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={descriptionOpen}
                    onClick={(e) => {
                      if (e.detail > 0) e.currentTarget.blur();
                      setDescriptionOpen((v) => !v);
                    }}
                    className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-surface-2/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-muted shrink-0">
                        Descripción
                      </span>
                      {!descriptionOpen && (
                        <span className="text-fg truncate">
                          {descriptionPreview}
                        </span>
                      )}
                    </div>
                    <ChevronDown
                      size={13}
                      className={`text-muted shrink-0 transition-transform ${
                        descriptionOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {descriptionOpen && (
                    <div className="px-3.5 pb-3 pt-1.5 border-t border-border/60">
                      <p className="text-fg whitespace-pre-wrap leading-relaxed">
                        {incident.description}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "timeline" && (
                <IncidentTimelineSection
                  incident={incident}
                  timelineEvents={detail.timelineEvents}
                  isLoadingTimeline={detail.isLoadingTimeline}
                  noteInput={detail.noteInput}
                  onNoteInputChange={detail.setNoteInput}
                  onAddNote={detail.handleAddNote}
                  isAddingNote={detail.isAddingNote}
                  onDeleteAttachment={(att) => void detail.handleDeleteAttachment(att.id)}
                  deletingAttachmentId={detail.deletingAttachmentId}
                  timelineFilterActor={detail.timelineFilterActor}
                  onClearTimelineFilter={() => detail.setTimelineFilterActor(null)}
                  showDescription={false}
                />
              )}

              {activeTab === "rca" && (
                <IncidentRCASection
                  incident={incident}
                  rcaRootCause={detail.rcaRootCause}
                  onRcaRootCauseChange={detail.setRcaRootCause}
                  rcaResolutionSummary={detail.rcaResolutionSummary}
                  onRcaResolutionSummaryChange={detail.setRcaResolutionSummary}
                  rcaPreventiveActions={detail.rcaPreventiveActions}
                  onRcaPreventiveActionsChange={detail.setRcaPreventiveActions}
                  onSaveRca={detail.handleSaveRca}
                  isSavingRca={detail.isSavingRca}
                  onNavigate={navigate}
                  onIncidentUpdated={detail.applyIncidentUpdate}
                  onUploadRcaAttachment={detail.handleUploadRcaAttachment}
                  onDeleteAttachment={detail.handleDeleteAttachment}
                  isUploadingAttachment={detail.isUploadingAttachment}
                  deletingAttachmentId={detail.deletingAttachmentId}
                  showProbableCause={!hasStrongPcEvidence}
                />
              )}

              {activeTab === "alerts" && (
                <IncidentAlertsSection
                  linkedAlerts={detail.linkedAlerts}
                  isLoading={detail.isLoadingAlerts}
                  onNavigate={navigate}
                />
              )}
            </div>
          </section>
        </div>

        {/* RIGHT RAIL (360 px): Flush top (top-0), uniform gap-4, sticky with internal scroll */}
        <aside className="xl:sticky xl:top-0 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto xl:pr-1">
          <div className="flex flex-col gap-4 pb-4">
            <IncidentSLACard incident={incident} variant="full" />

            <IncidentLinkedServiceCard
              incident={incident}
              onNavigate={navigate}
              getModuleRoute={getModuleRouteWithTarget}
              surfaceClassName="bg-surface"
            />

            <IncidentPeoplePanel
              incident={incident}
              teams={detail.teams}
              teamAssigneeState={detail.teamAssigneeState}
              onTeamAssigneeStateChange={detail.setTeamAssigneeState}
              onTeamChange={detail.handleQuickTeamChange}
              isSavingTeam={detail.isSavingAssignee}
              onAcknowledge={detail.handleAcknowledge}
              isAcknowledging={detail.isAcknowledging}
              onIncidentUpdated={detail.applyIncidentUpdate}
              onFilterTimelineByPerson={(actor) => {
                detail.setTimelineFilterActor(actor);
                handleTabChange("timeline");
              }}
              collapsible
              defaultOpen={false}
            />
          </div>
        </aside>
      </div>

      {/* Edit modal */}
      {showEditForm && (
        <IncidentForm
          incident={incident}
          hasNotificationChannels={detail.hasNotificationChannels}
          onNavigate={navigate}
          onSubmit={async (data) => {
            await detail.handleEditSubmit(data);
            setShowEditForm(false);
          }}
          onClose={() => setShowEditForm(false)}
        />
      )}

      {/* Delete confirmation */}
      <ConfirmDelete
        isOpen={confirmDeleteOpen}
        itemName={`${incident.title} (eliminará también sus alertas vinculadas, bitácora y RCA)`}
        isDeleting={detail.isDeleting}
        onConfirm={detail.handleDelete}
        onClose={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}
