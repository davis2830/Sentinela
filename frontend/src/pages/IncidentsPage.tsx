import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useIncidentsWorkspace } from "./workspaces/useIncidentsWorkspace";
import AdminButton from "../components/common/AdminButton";
import type { Incident } from "../types/incidents";
import EmptyState from "../components/common/EmptyState";
import ConfirmDelete from "../components/common/ConfirmDelete";
import IncidentForm from "../components/incidents/IncidentForm";
import IncidentCard from "../components/incidents/IncidentCard";
import IncidentTableView from "../components/incidents/IncidentTableView";
import IncidentDetailDrawer from "../components/incidents/IncidentDetailDrawer";
import IncidentKPIStrip from "../components/incidents/IncidentKPIStrip";
import IncidentPeoplePanel from "../components/incidents/IncidentPeoplePanel";
import IncidentSLAPolicyModal from "../components/incidents/IncidentSLAPolicyModal";
import { CONNECTIVITY_MODULES } from "../components/incidents/incidentFormatters";
import { NOCPageHeader, NOCBulkActionBar } from "../components/common/noc";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  ModuleToolbar,
  type ToolbarStatusChip,
} from "../components/common/module";
import { usePersistentDensity } from "../hooks/usePersistentViewMode";
import { useClientPagination } from "../hooks/useClientPagination";
import {
  AlertOctagon,
  CheckCircle2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";

export default function IncidentsPage() {
  const queryClient = useQueryClient();
  const {
    navigate,
    organizationId,
    selectedIncident,
    activeIncident,
    setSelectedIncident,
    timelineFilterActor,
    setTimelineFilterActor,
    acknowledgeMutation,
    showForm,
    setShowForm,
    showSlaPolicyModal,
    setShowSlaPolicyModal,
    editingIncident,
    setEditingIncident,
    deleteTarget,
    setDeleteTarget,
    noteInput,
    setNoteInput,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    priorityFilter,
    setPriorityFilter,
    slaFilter,
    setSlaFilter,
    moduleFilter,
    setModuleFilter,
    onlyMine,
    setOnlyMine,
    viewMode,
    setViewMode,
    selectedIds,
    setSelectedIds,
    drawerTab,
    setDrawerTab,
    bulkProcessing,
    rcaRootCause,
    setRcaRootCause,
    rcaResolutionSummary,
    setRcaResolutionSummary,
    rcaPreventiveActions,
    setRcaPreventiveActions,
    assigneeState,
    setAssigneeState,
    teamAssigneeState,
    setTeamAssigneeState,
    stats,
    hasNotificationChannels,
    isLoading,
    teams,
    timelineEvents,
    isLoadingTimeline,
    linkedAlerts,
    updateMutation,
    deleteMutation,
    addNoteMutation,
    rcaMutation,
    assignMutation,
    handleToggleSelect,
    handleSelectAllToggle,
    handleBulkAction,
    handleFormSubmit,
    handleAddNote,
    handleSaveRca,
    handleSaveAssignee,
    handleQuickTeamChange,
    handleStatusChange,
    handleOpenCreate,
    handleOpenEdit,
    handleExportCSV,
    getModuleRoute,
    getModuleIcon,
    allIncidents,
    filteredIncidents,
    currentStepIndex,
  } = useIncidentsWorkspace();

  const [density, setDensity] = usePersistentDensity("incidents", "compact");
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const incidentsPagination = useClientPagination(filteredIncidents, 25);

  const selectedIndex = selectedIncident
    ? filteredIncidents.findIndex((i) => i.id === selectedIncident.id)
    : -1;
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < filteredIncidents.length - 1;

  const openCount = allIncidents.filter((i) => i.status === "open").length;
  const investigatingCount = allIncidents.filter((i) => i.status === "investigating").length;
  const mitigatedCount = allIncidents.filter((i) => i.status === "mitigated").length;
  const resolvedCount = allIncidents.filter((i) => i.status === "resolved").length;
  const closedCount = allIncidents.filter((i) => i.status === "closed").length;

  const statusChips: ToolbarStatusChip[] = [
    {
      key: "all",
      label: `Todos ${allIncidents.length}`,
      count: allIncidents.length,
      tone: "neutral",
    },
    {
      key: "open",
      label: `Abiertos ${openCount}`,
      count: openCount,
      tone: "danger",
      pulse: allIncidents.some((i) => i.status === "open" && i.priority === "critical"),
    },
    {
      key: "investigating",
      label: `Investigando ${investigatingCount}`,
      count: investigatingCount,
      tone: "warning",
    },
    {
      key: "mitigated",
      label: `Mitigados ${mitigatedCount}`,
      count: mitigatedCount,
      tone: "info",
    },
    {
      key: "resolved",
      label: `Resueltos ${resolvedCount}`,
      count: resolvedCount,
      tone: "success",
    },
    {
      key: "closed",
      label: `Cerrados ${closedCount}`,
      count: closedCount,
      tone: "neutral",
    },
  ];

  const activeFiltersCount =
    (priorityFilter !== "all" ? 1 : 0) +
    (slaFilter !== "all" ? 1 : 0) +
    (moduleFilter !== "all" ? 1 : 0) +
    (onlyMine ? 1 : 0) +
    (statusFilter === "active" || statusFilter === "identified" ? 1 : 0);

  const resetAllFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setSlaFilter("all");
    setModuleFilter("all");
    setOnlyMine(false);
  };

  const hasAnyFilter =
    Boolean(searchTerm) ||
    statusFilter !== "all" ||
    priorityFilter !== "all" ||
    slaFilter !== "all" ||
    moduleFilter !== "all" ||
    onlyMine;

  const openIncidentFullPage = (
    incident: Incident,
    preferredTab?: "timeline" | "rca" | "alerts" | "details",
  ) => {
    const mappedTab =
      preferredTab === "rca" || preferredTab === "alerts"
        ? preferredTab
        : "timeline";
    const params = new URLSearchParams({
      tab: mappedTab,
      returnTo: "/incidents",
    });
    setSelectedIncident(null);
    navigate(`/incidents/${incident.id}?${params.toString()}`, {
      state: { incident },
    });
  };

  return (
    <div className="compact-workspace space-y-5 animate-in fade-in duration-300 font-sans">
      <NOCPageHeader
        queryKeys={[
          "incidents-list",
          "incidents-stats",
          "incident-timeline",
          "incident-alerts",
          "org-members-select",
          "teams-list-select",
        ]}
        title="Incidentes"
        description="Seguimiento de incidentes, metas SLA, responsables y análisis postmortem."
        icon={<AlertOctagon size={24} />}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSlaPolicyModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-border-input bg-surface text-fg hover:border-accent text-xs font-medium transition-colors cursor-pointer"
            >
              <ShieldCheck size={14} className="text-accent" />
              <span>Política SLA</span>
            </button>
            <AdminButton
              capability="incidents.create"
              type="button"
              onClick={handleOpenCreate}
              className="flex items-center gap-1.5 bg-accent text-accent-fg font-semibold px-4 py-2 rounded-full text-xs hover:opacity-90 transition-all shadow-sm cursor-pointer"
            >
              <Plus size={15} />
              <span>Abrir incidente</span>
            </AdminButton>
          </div>
        }
      />

      <IncidentKPIStrip
        stats={stats}
        onQuickFilterActive={() => {
          setSlaFilter("all");
          setStatusFilter(statusFilter === "active" ? "all" : "active");
        }}
        onQuickFilterSla={(next) => {
          setSlaFilter(slaFilter === next ? "all" : next);
        }}
      />

      <ModuleToolbar
        testId="incidents-toolbar"
        search={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por título, servicio afectado o responsable..."
        statusFilter={statusFilter}
        onStatusFilterChange={(val) =>
          setStatusFilter(
            val as
            | "all"
            | "active"
            | "open"
            | "investigating"
            | "identified"
            | "mitigated"
            | "resolved"
            | "closed"
          )
        }
        statusChips={statusChips}
        activeFiltersCount={activeFiltersCount}
        onResetFilters={resetAllFilters}
        filterContent={
          <div className="space-y-3.5">
            <div>
              <span className="block text-[11px] uppercase tracking-wider text-muted font-mono mb-1.5">
                Prioridad
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: "all", label: "Todas" },
                    { id: "critical", label: "Crítica (P1)" },
                    { id: "high", label: "Alta (P2)" },
                    { id: "medium", label: "Media (P3)" },
                    { id: "low", label: "Baja (P4)" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPriorityFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${priorityFilter === opt.id
                      ? "bg-accent/15 border-accent/40 text-accent font-semibold"
                      : "bg-surface-2 border-border text-muted hover:text-fg"
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[11px] uppercase tracking-wider text-muted font-mono mb-1.5">
                Estado SLA
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: "all", label: "Todos" },
                    { id: "breached", label: "Fuera de SLA" },
                    { id: "at_risk", label: "En riesgo" },
                    { id: "met", label: "Dentro de SLA" },
                    { id: "partial", label: "SLA parcial" },
                    { id: "paused", label: "Pausado" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSlaFilter(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${slaFilter === opt.id
                      ? "bg-accent/15 border-accent/40 text-accent font-semibold"
                      : "bg-surface-2 border-border text-muted hover:text-fg"
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[11px] uppercase tracking-wider text-muted font-mono mb-1.5">
                Módulo de conectividad
              </span>
              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-2 border border-border-input text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <option value="all">Todos los módulos</option>
                {CONNECTIVITY_MODULES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border">
              <button
                type="button"
                onClick={() =>
                  setStatusFilter(statusFilter === "active" ? "all" : "active")
                }
                className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${statusFilter === "active"
                  ? "bg-warn/15 border-warn/40 text-warn font-semibold"
                  : "bg-surface-2 border-border text-muted hover:text-fg"
                  }`}
              >
                Solo activos
              </button>
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${onlyMine
                  ? "bg-accent/15 border-accent/40 text-accent font-semibold"
                  : "bg-surface-2 border-border text-muted hover:text-fg"
                  }`}
              >
                Asignados a mí
              </button>
            </div>
          </div>
        }
        density={density}
        onDensityChange={setDensity}
        onExportCSV={handleExportCSV}
        canExport={allIncidents.length > 0}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      <NOCBulkActionBar
        selectedCount={selectedIds.length}
        onClearSelection={() => setSelectedIds([])}
        itemLabel="incidentes"
        actions={
          <>
            <AdminButton
              capability="incidents.resolve"
              type="button"
              onClick={() => handleBulkAction("resolve")}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-accent text-accent-fg font-semibold rounded-full text-xs hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 size={13} />
              Resolver
            </AdminButton>
            <AdminButton
              capability="incidents.update"
              type="button"
              onClick={() => handleBulkAction("mitigate")}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-surface border border-border-input text-fg hover:border-accent font-semibold rounded-full text-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert size={13} />
              Mitigar
            </AdminButton>
            <AdminButton
              capability="incidents.resolve"
              type="button"
              onClick={() => handleBulkAction("close")}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-surface border border-border-input text-muted hover:text-fg font-semibold rounded-full text-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              <XCircle size={13} />
              Cerrar
            </AdminButton>
            <AdminButton
              capability="incidents.delete"
              type="button"
              onClick={() => setConfirmBulkDelete(true)}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-down text-accent-fg font-semibold rounded-full text-xs hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Trash2 size={13} />
              {bulkProcessing ? "Eliminando..." : "Eliminar"}
            </AdminButton>
          </>
        }
      />

      {isLoading ? (
        <ModuleListSkeleton
          viewMode={viewMode}
          density={density}
          columns={5}
          label="Cargando incidentes..."
        />
      ) : filteredIncidents.length > 0 ? (
        <>
          {viewMode === "grid" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {incidentsPagination.pageItems.map((incident: Incident) => (
                <IncidentCard
                  key={incident.id}
                  incident={incident}
                  isSelected={selectedIds.includes(incident.id)}
                  onToggleSelect={() => handleToggleSelect(incident.id)}
                  onClick={() => setSelectedIncident(incident)}
                  onOpenFullPage={(e) => {
                    e.stopPropagation();
                    openIncidentFullPage(incident);
                  }}
                  onEdit={(e) => handleOpenEdit(incident, e)}
                  onDelete={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(incident);
                  }}
                />
              ))}
            </div>
          ) : (
            <IncidentTableView
              incidents={incidentsPagination.pageItems}
              selectedIds={selectedIds}
              selectedIncidentId={selectedIncident?.id}
              density={density}
              onToggleSelect={handleToggleSelect}
              onSelectAll={handleSelectAllToggle}
              onRowClick={(incident) => setSelectedIncident(incident)}
              onOpenFullPage={(e, incident) => {
                e.stopPropagation();
                openIncidentFullPage(incident);
              }}
              onEdit={(e, incident) => handleOpenEdit(incident, e)}
              onDelete={(e, incident) => {
                e.stopPropagation();
                setDeleteTarget(incident);
              }}
            />
          )}
          <DirectoryPagination directory={incidentsPagination.directory} />
        </>
      ) : (
        <EmptyState
          capability="incidents.create"
          icon={AlertOctagon}
          title={
            hasAnyFilter
              ? "No se encontraron incidentes con los filtros aplicados"
              : "No hay incidentes operativos reportados"
          }
          description={
            hasAnyFilter
              ? "Prueba otro término de búsqueda o restablece los filtros seleccionados."
              : "Todos los servicios operan sin incidentes abiertos."
          }
          actionLabel={hasAnyFilter ? "Limpiar filtros" : "Abrir incidente"}
          onAction={() => {
            if (hasAnyFilter) {
              resetAllFilters();
            } else {
              handleOpenCreate();
            }
          }}
        />
      )}

      <IncidentDetailDrawer
        incident={activeIncident}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setSelectedIncident(null)}
        onOpenFullPage={
          activeIncident
            ? () => openIncidentFullPage(activeIncident, drawerTab)
            : undefined
        }
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => hasPrev && setSelectedIncident(filteredIncidents[selectedIndex - 1])}
        onNext={() => hasNext && setSelectedIncident(filteredIncidents[selectedIndex + 1])}
        currentStepIndex={currentStepIndex}
        timelineEvents={timelineEvents || []}
        isLoadingTimeline={isLoadingTimeline}
        linkedAlerts={linkedAlerts || []}
        teams={teams}
        hasNotificationChannels={hasNotificationChannels}
        noteInput={noteInput}
        onNoteInputChange={setNoteInput}
        onAddNote={handleAddNote}
        isAddingNote={addNoteMutation.isPending}
        rcaRootCause={rcaRootCause}
        onRcaRootCauseChange={setRcaRootCause}
        rcaResolutionSummary={rcaResolutionSummary}
        onRcaResolutionSummaryChange={setRcaResolutionSummary}
        rcaPreventiveActions={rcaPreventiveActions}
        onRcaPreventiveActionsChange={setRcaPreventiveActions}
        onSaveRca={handleSaveRca}
        isSavingRca={rcaMutation.isPending}
        assigneeState={assigneeState}
        onAssigneeStateChange={setAssigneeState}
        teamAssigneeState={teamAssigneeState}
        onTeamAssigneeStateChange={setTeamAssigneeState}
        onSaveAssignee={handleSaveAssignee}
        isSavingAssignee={assignMutation.isPending}
        onStatusChange={handleStatusChange}
        isUpdatingStatus={updateMutation.isPending}
        onAcknowledge={(inc) => acknowledgeMutation.mutate(inc.id)}
        isAcknowledging={acknowledgeMutation.isPending}
        onEdit={(inc) => handleOpenEdit(inc)}
        onDelete={(inc) => setDeleteTarget(inc)}
        getModuleRoute={getModuleRoute}
        getModuleIcon={getModuleIcon}
        onNavigate={navigate}
        timelineFilterActor={timelineFilterActor}
        onClearTimelineFilter={() => setTimelineFilterActor(null)}
        onIncidentUpdated={(updated) => {
          setSelectedIncident(updated);
          void queryClient.invalidateQueries({ queryKey: ["incidents-list", organizationId] });
          void queryClient.invalidateQueries({ queryKey: ["incidents-stats", organizationId] });
          void queryClient.invalidateQueries({ queryKey: ["incident-detail", organizationId, updated.id] });
          void queryClient.invalidateQueries({ queryKey: ["incident-timeline", organizationId, updated.id] });
        }}
        peoplePanel={
          activeIncident ? (
            <IncidentPeoplePanel
              incident={activeIncident}
              teams={teams}
              teamAssigneeState={teamAssigneeState}
              onTeamAssigneeStateChange={setTeamAssigneeState}
              onTeamChange={handleQuickTeamChange}
              isSavingTeam={assignMutation.isPending}
              onAcknowledge={() => acknowledgeMutation.mutate(activeIncident.id)}
              isAcknowledging={acknowledgeMutation.isPending}
              onIncidentUpdated={(updated) => {
                setSelectedIncident(updated);
                void queryClient.invalidateQueries({ queryKey: ["incidents-list", organizationId] });
                void queryClient.invalidateQueries({ queryKey: ["incidents-stats", organizationId] });
                void queryClient.invalidateQueries({ queryKey: ["incident-detail", organizationId, updated.id] });
                void queryClient.invalidateQueries({ queryKey: ["incident-timeline", organizationId, updated.id] });
              }}
              onFilterTimelineByPerson={(actor) => {
                setTimelineFilterActor(actor);
                setDrawerTab("timeline");
              }}
            />
          ) : undefined
        }
      />

      {showForm && (
        <IncidentForm
          incident={editingIncident}
          hasNotificationChannels={hasNotificationChannels}
          onNavigate={navigate}
          onSubmit={handleFormSubmit}
          onClose={() => {
            setShowForm(false);
            setEditingIncident(null);
          }}
        />
      )}

      {showSlaPolicyModal && (
        <IncidentSLAPolicyModal
          onClose={() => setShowSlaPolicyModal(false)}
          onNavigate={navigate}
        />
      )}

      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={
          deleteTarget
            ? `${deleteTarget.title} (eliminará también sus alertas vinculadas, bitácora y RCA)`
            : "este incidente"
        }
        isDeleting={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedIds.length} incidentes seleccionados (incluyendo su bitácora, alertas vinculadas y RCA)`}
        isDeleting={bulkProcessing}
        onConfirm={() => {
          setConfirmBulkDelete(false);
          void handleBulkAction("delete");
        }}
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
