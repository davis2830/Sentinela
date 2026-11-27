import { useState } from "react";
import { useIncidentsWorkspace } from "./workspaces/useIncidentsWorkspace";
import CompactModuleSummary from "../components/common/CompactModuleSummary";
import AdminButton from "../components/common/AdminButton";
import type { Incident } from "../types/incidents";
import EmptyState from "../components/common/EmptyState";
import ConfirmDelete from "../components/common/ConfirmDelete";
import IncidentForm from "../components/incidents/IncidentForm";
import IncidentCard from "../components/incidents/IncidentCard";
import IncidentTableView from "../components/incidents/IncidentTableView";
import IncidentDetailDrawer from "../components/incidents/IncidentDetailDrawer";
import { NOCPageHeader, NOCBulkActionBar } from "../components/common/noc";
import { ModuleToolbar, type ToolbarStatusChip } from "../components/common/module";
import { usePersistentDensity } from "../hooks/usePersistentViewMode";
import {
  AlertOctagon,
  Plus,
  Loader2,
  Trash2,
  CheckCircle2,
  XCircle,
  ShieldAlert,
} from "lucide-react";

export default function IncidentsPage() {
  const {
    navigate,
    selectedIncident,
    setSelectedIncident,
    showForm,
    setShowForm,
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
    autoRefresh,
    incidents,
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
    handleStatusChange,
    handleOpenCreate,
    handleOpenEdit,
    handleExportCSV,
    getModuleRoute,
    getModuleIcon,
    allIncidents,
    totalCount,
    criticalCount,
    inProgressCount,
    resolvedCount,
    filteredIncidents,
    currentStepIndex,
  } = useIncidentsWorkspace();

  const [density, setDensity] = usePersistentDensity("incidents", "compact");
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const selectedIndex = selectedIncident
    ? filteredIncidents.findIndex((i) => i.id === selectedIncident.id)
    : -1;
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < filteredIncidents.length - 1;

  const statusChips: ToolbarStatusChip[] = [
    {
      key: "open",
      label: "Abiertos",
      count: allIncidents.filter((i) => i.status === "open").length,
      tone: "danger",
      pulse: allIncidents.some((i) => i.status === "open" && i.priority === "critical"),
    },
    {
      key: "investigating",
      label: "Investigando",
      count: allIncidents.filter((i) => i.status === "investigating").length,
      tone: "warning",
    },
    {
      key: "mitigated",
      label: "Mitigados",
      count: allIncidents.filter((i) => i.status === "mitigated").length,
      tone: "info",
    },
    {
      key: "resolved",
      label: "Resueltos",
      count: allIncidents.filter((i) => i.status === "resolved").length,
      tone: "success",
    },
    {
      key: "closed",
      label: "Cerrados",
      count: allIncidents.filter((i) => i.status === "closed").length,
      tone: "neutral",
      hideWhenZero: true,
    },
  ];

  const activeFiltersCount =
    (priorityFilter !== "all" ? 1 : 0) +
    (statusFilter === "active" || statusFilter === "identified" ? 1 : 0);

  return (
    <div className="compact-workspace space-y-6 animate-in fade-in duration-300 font-sans">
      <NOCPageHeader
        queryKeys={[
          "incidents-list",
          "incidents-stats",
          "incident-timeline",
          "incident-alerts",
          "org-members-select",
          "teams-list-select",
        ]}
        title="Gestión de Incidentes"
        badgeText="CENTRO DE INCIDENTES"
        description="Ciclo de vida ITIL/SRE, asignación de responsables, RCA colaborativo y control de MTTR."
        icon={<AlertOctagon size={26} />}
        autoRefresh={{
          enabled: autoRefresh.enabled,
          countdown: autoRefresh.countdown,
          onToggle: autoRefresh.toggle,
        }}
        actions={
          <AdminButton
            capability="incidents.create"
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 bg-accent-green text-black font-semibold px-4 py-2 rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 cursor-pointer"
          >
            <Plus size={15} />
            <span>Nuevo incidente</span>
          </AdminButton>
        }
      />

      <CompactModuleSummary
        items={[
          { label: "Incidentes", value: incidents ? totalCount : null },
          { label: "Críticos activos", value: incidents ? criticalCount : null },
          { label: "En gestión", value: incidents ? inProgressCount : null },
          { label: "Resueltos / Cerrados", value: incidents ? resolvedCount : null },
        ]}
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
        onResetFilters={() => {
          setPriorityFilter("all");
          setStatusFilter("all");
        }}
        filterContent={
          <div className="space-y-3">
            <div>
              <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono mb-1.5">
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
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                      priorityFilter === opt.id
                        ? "bg-accent-green/15 border-accent-green/40 text-accent-green font-semibold"
                        : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono mb-1.5">
                Estados adicionales
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter(statusFilter === "active" ? "all" : "active")
                  }
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                    statusFilter === "active"
                      ? "bg-amber-500/15 border-amber-500/40 text-amber-300 font-semibold"
                      : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
                  }`}
                >
                  Solo activos
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter(statusFilter === "identified" ? "all" : "identified")
                  }
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                    statusFilter === "identified"
                      ? "bg-sky-500/15 border-sky-500/40 text-sky-300 font-semibold"
                      : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
                  }`}
                >
                  Identificados
                </button>
              </div>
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
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-accent-green text-black font-semibold rounded-full text-xs hover:bg-accent-green/90 transition-all disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 size={13} />
              Resolver
            </AdminButton>
            <AdminButton
              capability="incidents.update"
              type="button"
              onClick={() => handleBulkAction("mitigate")}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-500 text-black font-semibold rounded-full text-xs hover:bg-teal-400 transition-all disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert size={13} />
              Mitigar
            </AdminButton>
            <AdminButton
              capability="incidents.resolve"
              type="button"
              onClick={() => handleBulkAction("close")}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-bg-card border border-border-base text-text-muted hover:text-text-main font-semibold rounded-full text-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              <XCircle size={13} />
              Cerrar
            </AdminButton>
            <AdminButton
              capability="incidents.delete"
              type="button"
              onClick={() => setConfirmBulkDelete(true)}
              disabled={bulkProcessing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-accent-red text-white font-semibold rounded-full text-xs hover:bg-accent-red/90 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Trash2 size={13} />
              {bulkProcessing ? "Eliminando..." : "Eliminar"}
            </AdminButton>
          </>
        }
      />

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="animate-spin text-accent-green" size={32} />
        </div>
      ) : filteredIncidents.length > 0 ? (
        viewMode === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredIncidents.map((incident: Incident) => (
              <IncidentCard
                key={incident.id}
                incident={incident}
                isSelected={selectedIds.includes(incident.id)}
                onToggleSelect={() => handleToggleSelect(incident.id)}
                onClick={() => setSelectedIncident(incident)}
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
            incidents={filteredIncidents}
            selectedIds={selectedIds}
            selectedIncidentId={selectedIncident?.id}
            density={density}
            onToggleSelect={handleToggleSelect}
            onSelectAll={handleSelectAllToggle}
            onRowClick={(incident) => setSelectedIncident(incident)}
            onEdit={(e, incident) => handleOpenEdit(incident, e)}
            onDelete={(e, incident) => {
              e.stopPropagation();
              setDeleteTarget(incident);
            }}
          />
        )
      ) : (
        <EmptyState
          capability="incidents.create"
          icon={AlertOctagon}
          title={
            searchTerm || statusFilter !== "all" || priorityFilter !== "all"
              ? "No se encontraron incidentes con los filtros aplicados"
              : "No hay incidentes operativos reportados"
          }
          description={
            searchTerm || statusFilter !== "all" || priorityFilter !== "all"
              ? "Prueba otro término de búsqueda o restablece los filtros seleccionados."
              : "Todos los servicios operan sin incidentes abiertos."
          }
          actionLabel={
            searchTerm || statusFilter !== "all" || priorityFilter !== "all"
              ? "Limpiar filtros"
              : "Nuevo incidente"
          }
          onAction={() => {
            if (searchTerm || statusFilter !== "all" || priorityFilter !== "all") {
              setSearchTerm("");
              setStatusFilter("all");
              setPriorityFilter("all");
            } else {
              handleOpenCreate();
            }
          }}
        />
      )}

      <IncidentDetailDrawer
        incident={selectedIncident}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setSelectedIncident(null)}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => hasPrev && setSelectedIncident(filteredIncidents[selectedIndex - 1])}
        onNext={() => hasNext && setSelectedIncident(filteredIncidents[selectedIndex + 1])}
        currentStepIndex={currentStepIndex}
        timelineEvents={timelineEvents || []}
        isLoadingTimeline={isLoadingTimeline}
        linkedAlerts={linkedAlerts || []}
        teams={teams}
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
        onEdit={(inc) => handleOpenEdit(inc)}
        onDelete={(inc) => setDeleteTarget(inc)}
        getModuleRoute={getModuleRoute}
        getModuleIcon={getModuleIcon}
        onNavigate={navigate}
      />

      {showForm && (
        <IncidentForm
          incident={editingIncident}
          onSubmit={handleFormSubmit}
          onClose={() => {
            setShowForm(false);
            setEditingIncident(null);
          }}
        />
      )}

      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={deleteTarget?.title || "este incidente"}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedIds.length} incidentes seleccionados`}
        isDeleting={bulkProcessing}
        onConfirm={async () => {
          await handleBulkAction("delete");
          setConfirmBulkDelete(false);
        }}
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
