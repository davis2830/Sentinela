import { useMemo, useState } from "react";
import { useAlertsWorkspace } from "./workspaces/useAlertsWorkspace";
import AdminButton from "../components/common/AdminButton";
import type { AlertRule, AlertSeverity, AlertStatus } from "../types/alerts";
import EmptyState from "../components/common/EmptyState";
import ConfirmDelete from "../components/common/ConfirmDelete";
import AlertRuleForm from "../components/alerts/AlertRuleForm";
import AlertRuleTableView from "../components/alerts/AlertRuleTableView";
import AlertTableView from "../components/alerts/AlertTableView";
import AlertCardsView from "../components/alerts/AlertCardsView";
import AlertRuleCardsView from "../components/alerts/AlertRuleCardsView";
import AlertInspectionDrawer from "../components/alerts/AlertInspectionDrawer";
import AlertRuleInspectionDrawer from "../components/alerts/AlertRuleInspectionDrawer";
import AlertSnoozeModal from "../components/alerts/AlertSnoozeModal";
import { NOCPageHeader, NOCBulkActionBar } from "../components/common/noc";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  ModuleToolbar,
  type ToolbarStatusChip,
} from "../components/common/module";
import { useClientPagination } from "../hooks/useClientPagination";
import { usePersistentDensity } from "../hooks/usePersistentViewMode";
import {
  Bell,
  Plus,
  Trash2,
  Play,
  Loader2,
  Sliders,
  AlertTriangle,
  CheckCircle,
  CheckCircle2,
  CheckCheck,
  CheckSquare,
  Info,
  X,
  Moon,
  Eye,
} from "lucide-react";

type FilterStatus = "all" | "unresolved" | AlertStatus;
type FilterSeverity = "all" | AlertSeverity;

export default function AlertsPage() {
  const {
    navigate,
    setSearchParams,
    targetIdFilter,
    activeTab,
    setActiveTab,
    showRuleModal,
    editingRule,
    deleteTarget,
    setDeleteTarget,
    viewMode,
    setViewMode,
    selectedAlert,
    setSelectedAlert,
    drawerTab,
    setDrawerTab,
    selectedAlertIds,
    setSelectedAlertIds,
    snoozeTarget,
    setSnoozeTarget,
    snoozeMinutes,
    setSnoozeMinutes,
    statusFilter,
    setStatusFilter,
    severityFilter,
    setSeverityFilter,
    searchTerm,
    setSearchTerm,
    actionNotification,
    setActionNotification,
    autoRefresh,
    rules,
    isLoadingRules,
    stats,
    isLoadingAlerts,
    getModuleRoute,
    getModuleName,
    deleteRuleMutation,
    updateAlertStatusMutation,
    acknowledgeAllMutation,
    resolveAllMutation,
    createIncidentMutation,
    evaluateMutation,
    snoozeAlertMutation,
    snoozeRuleMutation,
    bulkActionMutation,
    handleOpenCreateRule,
    handleOpenEditRule,
    handleCloseRuleModal,
    handleRuleSubmit,
    filteredAlerts,
    filteredRules,
    handleToggleSelectAlert,
    handleSelectAllVisible,
    handleExportCSV,
    handleConfirmSnooze,
    isItemSnoozed,
  } = useAlertsWorkspace();

  const [density, setDensity] = usePersistentDensity("alerts", "compact");
  const [ruleStatusFilter, setRuleStatusFilter] = useState<"all" | "enabled" | "paused">("all");
  const [selectedRule, setSelectedRule] = useState<AlertRule | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const visibleRules = useMemo(() => {
    return filteredRules.filter((r) => {
      if (ruleStatusFilter === "enabled") return r.enabled;
      if (ruleStatusFilter === "paused") return !r.enabled;
      return true;
    });
  }, [filteredRules, ruleStatusFilter]);

  // Prev / Next navigation for Alert drawer
  const selectedAlertIndex = selectedAlert
    ? filteredAlerts.findIndex((a) => a.id === selectedAlert.id)
    : -1;
  const hasPrevAlert = selectedAlertIndex > 0;
  const hasNextAlert =
    selectedAlertIndex >= 0 && selectedAlertIndex < filteredAlerts.length - 1;

  // Prev / Next navigation for Rule drawer
  const selectedRuleIndex = selectedRule
    ? visibleRules.findIndex((r) => r.id === selectedRule.id)
    : -1;
  const hasPrevRule = selectedRuleIndex > 0;
  const hasNextRule =
    selectedRuleIndex >= 0 && selectedRuleIndex < visibleRules.length - 1;

  const totalAlertsCount =
    (stats?.total_active ?? 0) + (stats?.acknowledged ?? 0) + (stats?.resolved ?? 0);
  const activeAlertsCount = stats?.total_active ?? 0;
  const ackAlertsCount = stats?.acknowledged ?? 0;
  const resolvedAlertsCount = stats?.resolved ?? 0;

  const alertStatusChips: ToolbarStatusChip[] = [
    {
      key: "all",
      label: `Todas ${totalAlertsCount}`,
      count: totalAlertsCount,
      tone: "neutral",
    },
    {
      key: "active",
      label: `Activas ${activeAlertsCount}`,
      count: activeAlertsCount,
      tone: "danger",
      pulse: (stats?.active_critical ?? 0) > 0,
    },
    {
      key: "acknowledged",
      label: `Reconocidas ${ackAlertsCount}`,
      count: ackAlertsCount,
      tone: "warning",
    },
    {
      key: "resolved",
      label: `Resueltas ${resolvedAlertsCount}`,
      count: resolvedAlertsCount,
      tone: "success",
    },
  ];

  const allRules = rules || [];
  const enabledRulesCount = allRules.filter((r) => r.enabled).length;
  const pausedRulesCount = allRules.filter((r) => !r.enabled).length;
  const ruleStatusChips: ToolbarStatusChip[] = [
    {
      key: "all",
      label: `Todas ${allRules.length}`,
      count: allRules.length,
      tone: "neutral",
    },
    {
      key: "enabled",
      label: `Activas ${enabledRulesCount}`,
      count: enabledRulesCount,
      tone: "success",
    },
    {
      key: "paused",
      label: `Pausadas ${pausedRulesCount}`,
      count: pausedRulesCount,
      tone: "neutral",
    },
  ];

  const alertsPagination = useClientPagination(filteredAlerts, 25);
  const rulesPagination = useClientPagination(visibleRules, 25);

  const activeFiltersCount =
    activeTab === "alerts"
      ? (severityFilter !== "all" ? 1 : 0) + (statusFilter === "unresolved" ? 1 : 0)
      : 0;

  return (
    <div className="compact-workspace space-y-6 animate-in fade-in duration-300 font-sans">
      <NOCPageHeader
        queryKeys={["alerts-list", "alerts-stats", "alert-rules"]}
        title="Alertas"
        description="Deduplicación inteligente, anti-flapping, silenciado temporal, simulación previa y enlace directo a módulos."
        icon={<Bell size={24} />}
        autoRefresh={{
          enabled: autoRefresh.enabled,
          countdown: autoRefresh.countdown,
          onToggle: autoRefresh.toggle,
        }}
        actions={
          <AdminButton
            capability="alerts.create"
            type="button"
            onClick={handleOpenCreateRule}
            className="flex items-center gap-1.5 bg-accent text-accent-fg font-semibold px-4 py-2 rounded-full text-xs hover:opacity-90 transition-all cursor-pointer"
          >
            <Plus size={15} />
            <span>Nueva regla</span>
          </AdminButton>
        }
      />

      {actionNotification && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-sans animate-in fade-in duration-200 ${
            actionNotification.type === "success"
              ? "bg-ok/10 border-ok/30 text-ok"
              : actionNotification.type === "error"
              ? "bg-down/10 border-down/30 text-down"
              : "bg-accent/10 border-accent/30 text-accent"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {actionNotification.type === "success" && <CheckCircle2 size={15} className="shrink-0" />}
            {actionNotification.type === "error" && <AlertTriangle size={15} className="shrink-0" />}
            {actionNotification.type === "info" && <Info size={15} className="shrink-0" />}
            <span className="font-medium">{actionNotification.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotification(null)}
            className="p-1 hover:bg-fg/10 rounded-full transition-colors cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <ModuleToolbar
        testId="alerts-toolbar"
        search={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          activeTab === "alerts"
            ? "Buscar por título, mensaje o módulo..."
            : "Buscar por nombre de regla o condición..."
        }
        statusFilter={activeTab === "alerts" ? statusFilter : ruleStatusFilter}
        onStatusFilterChange={(val) => {
          if (activeTab === "alerts") {
            setStatusFilter(val as FilterStatus);
          } else {
            setRuleStatusFilter(val as "all" | "enabled" | "paused");
          }
        }}
        statusChips={activeTab === "alerts" ? alertStatusChips : ruleStatusChips}
        leftExtra={
          <div className="inline-flex items-center rounded-xl bg-bg-dark border border-border-base p-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveTab("alerts");
                setSelectedRule(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "alerts"
                  ? "bg-bg-card text-text-main shadow-xs"
                  : "text-text-dim hover:text-text-main"
              }`}
            >
              Alertas
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("rules");
                setSelectedAlert(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "rules"
                  ? "bg-bg-card text-text-main shadow-xs"
                  : "text-text-dim hover:text-text-main"
              }`}
            >
              Reglas ({allRules.length})
            </button>
          </div>
        }
        activeFiltersCount={activeFiltersCount}
        onResetFilters={() => {
          setSeverityFilter("all");
          if (activeTab === "alerts") setStatusFilter("all");
          else setRuleStatusFilter("all");
        }}
        filterContent={
          activeTab === "alerts" ? (
            <div className="space-y-3">
              <div>
                <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono mb-1.5">
                  Severidad
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["all", "critical", "warning", "info"] as FilterSeverity[]).map((sv) => (
                    <button
                      key={sv}
                      type="button"
                      onClick={() => setSeverityFilter(sv)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        severityFilter === sv
                          ? "bg-accent-green/15 border-accent-green/40 text-accent-green font-semibold"
                          : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
                      }`}
                    >
                      {sv === "all"
                        ? "Todas"
                        : sv === "critical"
                        ? "Crítica"
                        : sv === "warning"
                        ? "Advertencia"
                        : "Informativa"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pt-2 border-t border-border-base/60 space-y-1.5">
                <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono">
                  Acciones rápidas
                </span>
                <AdminButton
                  capability="alerts.acknowledge"
                  type="button"
                  onClick={() => acknowledgeAllMutation.mutate()}
                  disabled={acknowledgeAllMutation.isPending || !stats?.total_active}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-text-main text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  <CheckCheck size={13} className="text-warn" />
                  <span>Reconocer todas</span>
                </AdminButton>
                <AdminButton
                  capability="alerts.resolve"
                  type="button"
                  onClick={() => resolveAllMutation.mutate()}
                  disabled={
                    resolveAllMutation.isPending ||
                    (!stats?.total_active && !stats?.acknowledged)
                  }
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-accent-green text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  <CheckSquare size={13} className="text-accent-green" />
                  <span>Resolver todas</span>
                </AdminButton>
              </div>
            </div>
          ) : undefined
        }
        density={density}
        onDensityChange={setDensity}
        onExportCSV={activeTab === "alerts" ? handleExportCSV : undefined}
        canExport={filteredAlerts.length > 0}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        rightExtra={
          activeTab === "rules" ? (
            <AdminButton
              capability="alerts.evaluate"
              type="button"
              onClick={() => evaluateMutation.mutate()}
              disabled={evaluateMutation.isPending}
              className="inline-flex items-center gap-1.5 bg-surface border border-border-input text-fg hover:border-accent font-medium px-3 py-1.5 rounded-full text-xs transition-colors disabled:opacity-50 cursor-pointer"
              title="Evaluar reglas habilitadas ahora (Celery también las evalúa cada 30 s)"
            >
              {evaluateMutation.isPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Play size={13} />
              )}
              <span>{evaluateMutation.isPending ? "Evaluando..." : "Evaluar reglas"}</span>
            </AdminButton>
          ) : undefined
        }
      />

      {targetIdFilter && activeTab === "alerts" && (
        <div className="flex items-center gap-2 text-xs text-text-muted rounded-xl border border-border-accent bg-bg-card px-3 py-2">
          <Bell size={14} className="text-accent-yellow" />
          <span>Mostrando alertas del objetivo seleccionado</span>
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="ml-auto text-accent-cyan hover:text-text-main cursor-pointer"
          >
            Quitar filtro
          </button>
        </div>
      )}

      <NOCBulkActionBar
        selectedCount={selectedAlertIds.length}
        itemLabel="alertas"
        onClearSelection={() => setSelectedAlertIds([])}
        actions={
          <>
            <AdminButton
              capability="alerts.acknowledge"
              type="button"
              onClick={() =>
                bulkActionMutation.mutate({
                  action: "acknowledge",
                  alert_ids: selectedAlertIds,
                })
              }
              disabled={bulkActionMutation.isPending}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-warn/15 border border-warn/40 text-warn hover:bg-warn/25 rounded-full text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
            >
              <Eye size={13} />
              Reconocer
            </AdminButton>
            <AdminButton
              capability="alerts.resolve"
              type="button"
              onClick={() =>
                bulkActionMutation.mutate({
                  action: "resolve",
                  alert_ids: selectedAlertIds,
                })
              }
              disabled={bulkActionMutation.isPending}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-ok/15 border border-ok/40 text-ok hover:bg-ok/25 rounded-full text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle size={13} />
              Resolver
            </AdminButton>
            <AdminButton
              capability="alerts.snooze"
              type="button"
              onClick={() =>
                setSnoozeTarget({
                  type: "bulk",
                  name: `${selectedAlertIds.length} alertas seleccionadas`,
                })
              }
              disabled={bulkActionMutation.isPending}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-warn/15 border border-warn/40 text-warn hover:bg-warn/25 rounded-full text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
            >
              <Moon size={13} />
              Silenciar
            </AdminButton>
            <AdminButton
              capability="alerts.delete"
              type="button"
              onClick={() => setConfirmBulkDelete(true)}
              disabled={bulkActionMutation.isPending}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-down/15 border border-down/40 text-down hover:bg-down/25 rounded-full text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer"
            >
              <Trash2 size={13} />
              Eliminar
            </AdminButton>
          </>
        }
      />

      {activeTab === "alerts" ? (
        isLoadingAlerts ? (
          <ModuleListSkeleton
            viewMode={viewMode}
            density={density}
            columns={4}
            label="Cargando alertas..."
          />
        ) : filteredAlerts.length > 0 ? (
          <>
            {viewMode === "grid" ? (
              <AlertCardsView
                alerts={alertsPagination.pageItems}
                selectedAlertIds={selectedAlertIds}
                isItemSnoozed={isItemSnoozed}
                getModuleName={getModuleName}
                getModuleRoute={getModuleRoute}
                onSelectAlert={setSelectedAlert}
                onToggleSelectAlert={handleToggleSelectAlert}
                onNavigate={navigate}
                onSnooze={(alert) =>
                  setSnoozeTarget({
                    type: "alert",
                    id: alert.id,
                    name: alert.title,
                    isCurrentlySnoozed: isItemSnoozed(alert.snoozed_until),
                  })
                }
                onCreateIncident={(id) => createIncidentMutation.mutate(id)}
                isCreatingIncident={createIncidentMutation.isPending}
                onUpdateStatus={(id, status) =>
                  updateAlertStatusMutation.mutate({ id, status })
                }
              />
            ) : (
              <AlertTableView
                alerts={alertsPagination.pageItems}
                selectedIds={selectedAlertIds}
                selectedAlertId={selectedAlert?.id}
                density={density}
                getModuleName={getModuleName}
                onToggleSelect={handleToggleSelectAlert}
                onSelectAll={handleSelectAllVisible}
                onSelectAlert={setSelectedAlert}
                onSnooze={(alert, e) => {
                  e.stopPropagation();
                  setSnoozeTarget({
                    type: "alert",
                    id: alert.id,
                    name: alert.title,
                    isCurrentlySnoozed: isItemSnoozed(alert.snoozed_until),
                  });
                }}
                onCreateIncident={(id, e) => {
                  e.stopPropagation();
                  createIncidentMutation.mutate(id);
                }}
                onAcknowledge={(id, e) => {
                  e.stopPropagation();
                  updateAlertStatusMutation.mutate({ id, status: "acknowledged" });
                }}
                onResolve={(id, e) => {
                  e.stopPropagation();
                  updateAlertStatusMutation.mutate({ id, status: "resolved" });
                }}
                isCreatingIncident={createIncidentMutation.isPending}
              />
            )}
            <DirectoryPagination directory={alertsPagination.directory} />
          </>
        ) : (
          <EmptyState
            capability="alerts.evaluate"
            icon={Bell}
            title={
              searchTerm || statusFilter !== "all" || severityFilter !== "all"
                ? "No se encontraron alertas con los filtros aplicados"
                : "No hay alertas activas en el sistema"
            }
            description={
              searchTerm || statusFilter !== "all" || severityFilter !== "all"
                ? "Ajusta la búsqueda o restablece los filtros de estado y severidad."
                : "Todos los servicios operan dentro de los umbrales configurados."
            }
            actionLabel={
              searchTerm || statusFilter !== "all" || severityFilter !== "all"
                ? "Limpiar filtros"
                : "Evaluar reglas ahora"
            }
            onAction={() => {
              if (searchTerm || statusFilter !== "all" || severityFilter !== "all") {
                setSearchTerm("");
                setStatusFilter("all");
                setSeverityFilter("all");
              } else {
                evaluateMutation.mutate();
              }
            }}
          />
        )
      ) : isLoadingRules ? (
        <ModuleListSkeleton
          viewMode={viewMode}
          density={density}
          columns={5}
          hasCheckbox={false}
          label="Cargando reglas de alerta..."
        />
      ) : visibleRules.length > 0 ? (
        <>
          {viewMode === "grid" ? (
            <AlertRuleCardsView
              rules={rulesPagination.pageItems}
              isItemSnoozed={isItemSnoozed}
              getModuleName={getModuleName}
              onSnooze={(rule) =>
                setSnoozeTarget({
                  type: "rule",
                  id: rule.id,
                  name: rule.name,
                  isCurrentlySnoozed: isItemSnoozed(rule.snoozed_until),
                })
              }
              onEdit={handleOpenEditRule}
              onDelete={setDeleteTarget}
            />
          ) : (
            <AlertRuleTableView
              rules={rulesPagination.pageItems}
              selectedRuleId={selectedRule?.id}
              density={density}
              getModuleName={getModuleName}
              isItemSnoozed={isItemSnoozed}
              onSelectRule={setSelectedRule}
              onEdit={handleOpenEditRule}
              onDelete={setDeleteTarget}
              onSnooze={(rule) =>
                setSnoozeTarget({
                  type: "rule",
                  id: rule.id,
                  name: rule.name,
                  isCurrentlySnoozed: isItemSnoozed(rule.snoozed_until),
                })
              }
            />
          )}
          <DirectoryPagination directory={rulesPagination.directory} />
        </>
      ) : (
        <EmptyState
          capability="alerts.create"
          icon={Sliders}
          title={
            searchTerm || ruleStatusFilter !== "all"
              ? "No se encontraron reglas con los filtros aplicados"
              : "No hay reglas de alerta configuradas"
          }
          description={
            searchTerm || ruleStatusFilter !== "all"
              ? "Prueba otro término de búsqueda o restablece el filtro."
              : "Define condiciones y umbrales automáticos para recibir avisos por tus canales de notificación."
          }
          actionLabel={
            searchTerm || ruleStatusFilter !== "all" ? "Limpiar filtros" : "Crear primera regla"
          }
          onAction={() => {
            if (searchTerm || ruleStatusFilter !== "all") {
              setSearchTerm("");
              setRuleStatusFilter("all");
            } else {
              handleOpenCreateRule();
            }
          }}
        />
      )}

      <AlertInspectionDrawer
        alert={selectedAlert}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setSelectedAlert(null)}
        hasPrev={hasPrevAlert}
        hasNext={hasNextAlert}
        onPrev={() => hasPrevAlert && setSelectedAlert(filteredAlerts[selectedAlertIndex - 1])}
        onNext={() => hasNextAlert && setSelectedAlert(filteredAlerts[selectedAlertIndex + 1])}
        getModuleName={getModuleName}
        getModuleRoute={getModuleRoute}
        onNavigate={navigate}
        isItemSnoozed={isItemSnoozed}
        onCreateIncident={(id) => createIncidentMutation.mutate(id)}
        isCreatingIncident={createIncidentMutation.isPending}
        onSnoozeAlert={(id, minutes) => snoozeAlertMutation.mutate({ id, minutes })}
        isSnoozing={snoozeAlertMutation.isPending}
        onUpdateStatus={(id, status) => updateAlertStatusMutation.mutate({ id, status })}
        isUpdatingStatus={updateAlertStatusMutation.isPending}
      />

      <AlertRuleInspectionDrawer
        rule={selectedRule}
        onClose={() => setSelectedRule(null)}
        hasPrev={hasPrevRule}
        hasNext={hasNextRule}
        onPrev={() => hasPrevRule && setSelectedRule(visibleRules[selectedRuleIndex - 1])}
        onNext={() => hasNextRule && setSelectedRule(visibleRules[selectedRuleIndex + 1])}
        getModuleName={getModuleName}
        isItemSnoozed={isItemSnoozed}
        onEdit={handleOpenEditRule}
        onSnooze={(rule) =>
          setSnoozeTarget({
            type: "rule",
            id: rule.id,
            name: rule.name,
            isCurrentlySnoozed: isItemSnoozed(rule.snoozed_until),
          })
        }
        onDelete={setDeleteTarget}
      />

      <AlertSnoozeModal
        target={snoozeTarget}
        snoozeMinutes={snoozeMinutes}
        onSetSnoozeMinutes={setSnoozeMinutes}
        onConfirm={handleConfirmSnooze}
        onRemoveSnooze={() => {
          setSnoozeMinutes(0);
          if (snoozeTarget?.type === "alert" && snoozeTarget.id) {
            snoozeAlertMutation.mutate({ id: snoozeTarget.id, minutes: 0 });
          } else if (snoozeTarget?.type === "rule" && snoozeTarget.id) {
            snoozeRuleMutation.mutate({ id: snoozeTarget.id, minutes: 0 });
          }
        }}
        onClose={() => setSnoozeTarget(null)}
      />

      {showRuleModal && (
        <AlertRuleForm
          rule={editingRule}
          onSubmit={handleRuleSubmit}
          onClose={handleCloseRuleModal}
        />
      )}

      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={deleteTarget?.name || "esta regla"}
        isDeleting={deleteRuleMutation.isPending}
        onConfirm={() => deleteTarget && deleteRuleMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedAlertIds.length} alertas seleccionadas`}
        isDeleting={bulkActionMutation.isPending}
        onConfirm={() => {
          bulkActionMutation.mutate(
            { action: "delete", alert_ids: selectedAlertIds },
            { onSettled: () => setConfirmBulkDelete(false) }
          );
        }}
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
