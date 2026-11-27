import { useLinkedResource } from "../hooks/useLinkedResource";
import { useUrlFilter } from "../hooks/useUrlFilter";
import CompactModuleSummary from "../components/common/CompactModuleSummary";
import AdminButton from "../components/common/AdminButton";
import EmptyState from "../components/common/EmptyState";
import ConfirmDelete from "../components/common/ConfirmDelete";
import { useAuthStore } from "../store/authStore";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Wrench,
  Plus,
  CheckCircle2,
  Play,
  XCircle,
  Trash2,
} from "lucide-react";
import { api } from "../services/api";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  usePersistentDensity,
  usePersistentViewMode,
} from "../hooks/usePersistentViewMode";
import NOCPageHeader from "../components/common/noc/NOCPageHeader";
import NOCBulkActionBar from "../components/common/noc/NOCBulkActionBar";
import { ModuleToolbar, type ToolbarStatusChip } from "../components/common/module";
import { MaintenanceCard } from "../components/maintenance/MaintenanceCard";
import { MaintenanceTableView } from "../components/maintenance/MaintenanceTableView";
import { MaintenanceWindowModal } from "../components/maintenance/MaintenanceWindowModal";
import { MaintenanceDetailDrawer } from "../components/maintenance/MaintenanceDetailDrawer";
import type { MaintenanceWindow, MaintenanceStats } from "../types";

export default function MaintenancePage() {
  const organizationId = useAuthStore((state) => state.user?.organization?.id);
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useUrlFilter("status", [
    "all",
    "scheduled",
    "in_progress",
    "completed",
    "cancelled",
  ] as const);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [drawerTarget, setDrawerTarget] = useState<MaintenanceWindow | null>(null);
  const [modalTarget, setModalTarget] = useState<MaintenanceWindow | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceWindow | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [viewMode, setViewMode] = usePersistentViewMode("maintenance", "table");
  const [density, setDensity] = usePersistentDensity("maintenance", "compact");
  const autoRefresh = useAutoRefresh({ scopeKey: "management", intervalSeconds: 30 });

  // Fetch all windows so status chip counts stay accurate across filters
  const { data: windows = [], isLoading } = useQuery<MaintenanceWindow[]>({
    queryKey: ["maintenance-windows", organizationId],
    queryFn: async () => {
      const res = await api.get("maintenance/");
      return res.data?.data || [];
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const { data: stats } = useQuery<MaintenanceStats>({
    queryKey: ["maintenance-stats", organizationId],
    queryFn: async () => {
      const res = await api.get("maintenance/stats/");
      return (
        res.data?.data || {
          active_in_progress: 0,
          upcoming_7d: 0,
          targets_in_maintenance: 0,
          scheduled_hours_month: 0,
        }
      );
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["maintenance-windows", organizationId] });
    queryClient.invalidateQueries({ queryKey: ["maintenance-stats", organizationId] });
  };

  const createMutation = useMutation({
    mutationFn: async (data: Partial<MaintenanceWindow>) => {
      const res = await api.post("maintenance/", data);
      return res.data?.data;
    },
    onSuccess: () => {
      invalidateAll();
      setIsModalOpen(false);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<MaintenanceWindow> }) => {
      const res = await api.patch(`maintenance/${id}/`, data);
      return res.data?.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      if (drawerTarget?.id === updated?.id) setDrawerTarget(updated);
      setIsModalOpen(false);
    },
  });

  const startMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`maintenance/${id}/start/`);
      return res.data?.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      if (drawerTarget?.id === updated?.id) setDrawerTarget(updated);
    },
  });

  const completeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`maintenance/${id}/complete/`);
      return res.data?.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      if (drawerTarget?.id === updated?.id) setDrawerTarget(updated);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post(`maintenance/${id}/cancel/`);
      return res.data?.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      if (drawerTarget?.id === updated?.id) setDrawerTarget(updated);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`maintenance/${id}/`);
    },
    onSuccess: () => {
      invalidateAll();
      if (drawerTarget?.id === deleteTarget?.id) setDrawerTarget(null);
      setDeleteTarget(null);
    },
  });

  const addUpdateMutation = useMutation({
    mutationFn: async ({
      id,
      message,
      status,
    }: {
      id: string;
      message: string;
      status?: string;
    }) => {
      const res = await api.post(`maintenance/${id}/updates/`, { message, status });
      return res.data?.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["maintenance-windows", organizationId] });
      if (drawerTarget) {
        api.get(`maintenance/${drawerTarget.id}/`).then((res) => {
          setDrawerTarget(res.data?.data);
        });
      }
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async ({ action, ids }: { action: string; ids: string[] }) => {
      const res = await api.post("maintenance/bulk-action/", {
        maintenance_ids: ids,
        action,
      });
      return res.data?.data;
    },
    onSuccess: () => {
      invalidateAll();
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
    },
  });

  const filteredWindows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return windows.filter((w) => {
      if (statusFilter !== "all" && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.title.toLowerCase().includes(q) ||
        (w.description || "").toLowerCase().includes(q) ||
        (w.targets || []).some((t) => (t.target_name || "").toLowerCase().includes(q))
      );
    });
  }, [windows, statusFilter, searchQuery]);

  const drawerIndex = drawerTarget
    ? filteredWindows.findIndex((w) => w.id === drawerTarget.id)
    : -1;
  const hasPrev = drawerIndex > 0;
  const hasNext = drawerIndex >= 0 && drawerIndex < filteredWindows.length - 1;

  const statusChips: ToolbarStatusChip[] = [
    {
      key: "in_progress",
      label: "En curso",
      count: windows.filter((w) => w.status === "in_progress").length,
      tone: "warning",
      pulse: windows.some((w) => w.status === "in_progress"),
    },
    {
      key: "scheduled",
      label: "Programados",
      count: windows.filter((w) => w.status === "scheduled").length,
      tone: "info",
    },
    {
      key: "completed",
      label: "Completados",
      count: windows.filter((w) => w.status === "completed").length,
      tone: "success",
    },
    {
      key: "cancelled",
      label: "Cancelados",
      count: windows.filter((w) => w.status === "cancelled").length,
      tone: "danger",
    },
  ];

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedIds.size === filteredWindows.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredWindows.map((w) => w.id)));
    }
  };

  const handleExportCSV = () => {
    if (!filteredWindows.length) return;
    const headers = [
      "ID",
      "Título",
      "Estado",
      "Inicio",
      "Fin",
      "Duración (min)",
      "Recurrencia",
      "Alertas Silenciadas",
      "Excluido de SLA",
      "Cuadrilla",
    ];
    const rows = filteredWindows.map((w) => [
      w.id,
      `"${(w.title || "").replace(/"/g, '""')}"`,
      w.status,
      w.start_time,
      w.end_time,
      w.duration_minutes,
      w.recurrence || "none",
      w.suppress_notifications ? "Sí" : "No",
      w.exclude_from_sla ? "Sí" : "No",
      `"${(w.responsible_team_name || "").replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `sentinel_maintenances_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useLinkedResource(windows, drawerTarget, setDrawerTarget);

  return (
    <div className="compact-workspace space-y-6 pb-16 font-sans">
      <NOCPageHeader
        queryKeys={["maintenance-windows", "maintenance-stats"]}
        title="Ventanas de Mantenimiento"
        badgeText="PLANIFICACIÓN & SUPRESIÓN"
        description="Planifica trabajos de infraestructura con supresión inteligente de alertas y protección de SLA."
        icon={<Wrench size={24} />}
        autoRefresh={{
          enabled: autoRefresh.enabled,
          countdown: autoRefresh.countdown,
          onToggle: autoRefresh.toggle,
        }}
        actions={
          <AdminButton
            capability="maintenance.create"
            type="button"
            onClick={() => {
              setModalTarget(null);
              setIsModalOpen(true);
            }}
            className="flex items-center gap-1.5 bg-accent-green text-black font-semibold px-4 py-2 rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 cursor-pointer"
          >
            <Plus size={15} />
            <span>Nuevo mantenimiento</span>
          </AdminButton>
        }
      />

      <CompactModuleSummary
        items={[
          { label: "En curso", value: stats?.active_in_progress ?? null },
          { label: "Próximos 7 días", value: stats?.upcoming_7d ?? null },
          { label: "Targets afectados", value: stats?.targets_in_maintenance ?? null },
          {
            label: "Horas mes actual",
            value:
              stats?.scheduled_hours_month != null
                ? `${stats.scheduled_hours_month}h`
                : null,
          },
        ]}
      />

      <ModuleToolbar
        testId="maintenance-toolbar"
        search={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Buscar por título, descripción o targets..."
        statusFilter={statusFilter}
        onStatusFilterChange={(val) =>
          setStatusFilter(
            val as "all" | "scheduled" | "in_progress" | "completed" | "cancelled"
          )
        }
        statusChips={statusChips}
        activeFiltersCount={0}
        onResetFilters={() => setStatusFilter("all")}
        density={density}
        onDensityChange={setDensity}
        onExportCSV={handleExportCSV}
        canExport={filteredWindows.length > 0}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      <NOCBulkActionBar
        selectedCount={selectedIds.size}
        onClearSelection={() => setSelectedIds(new Set())}
        itemLabel="mantenimientos"
        actions={
          <>
            <AdminButton
              capability="maintenance.start"
              type="button"
              disabled={bulkMutation.isPending}
              onClick={() =>
                bulkMutation.mutate({ action: "start", ids: Array.from(selectedIds) })
              }
              className="px-3 py-1.5 rounded-full bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play size={12} /> Iniciar
            </AdminButton>
            <AdminButton
              capability="maintenance.complete"
              type="button"
              disabled={bulkMutation.isPending}
              onClick={() =>
                bulkMutation.mutate({ action: "complete", ids: Array.from(selectedIds) })
              }
              className="px-3 py-1.5 rounded-full bg-accent-green text-black hover:bg-accent-green/90 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={12} /> Completar
            </AdminButton>
            <AdminButton
              capability="maintenance.cancel"
              type="button"
              disabled={bulkMutation.isPending}
              onClick={() =>
                bulkMutation.mutate({ action: "cancel", ids: Array.from(selectedIds) })
              }
              className="px-3 py-1.5 rounded-full bg-bg-card hover:bg-bg-card-hover border border-border-base text-text-muted hover:text-text-main text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <XCircle size={12} /> Cancelar
            </AdminButton>
            <AdminButton
              capability="maintenance.delete"
              type="button"
              disabled={bulkMutation.isPending}
              onClick={() => setConfirmBulkDelete(true)}
              className="px-3 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 size={12} /> Eliminar
            </AdminButton>
          </>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-56 bg-bg-card border border-border-base rounded-2xl animate-pulse p-6 space-y-4"
            >
              <div className="h-4 bg-bg-dark rounded-md w-1/3" />
              <div className="h-6 bg-bg-dark rounded-md w-3/4" />
              <div className="h-16 bg-bg-dark rounded-md w-full" />
            </div>
          ))}
        </div>
      ) : filteredWindows.length === 0 ? (
        <EmptyState
          capability="maintenance.create"
          icon={Wrench}
          title={
            searchQuery || statusFilter !== "all"
              ? "No se encontraron ventanas de mantenimiento"
              : "Sin ventanas de mantenimiento"
          }
          description={
            searchQuery || statusFilter !== "all"
              ? "Ajusta la búsqueda o restablece el filtro de estado."
              : "Planifica mantenimientos programados para silenciar alertas y excluir downtime del cálculo de SLA."
          }
          actionLabel={
            searchQuery || statusFilter !== "all"
              ? "Limpiar filtros"
              : "Programar mantenimiento"
          }
          onAction={() => {
            if (searchQuery || statusFilter !== "all") {
              setSearchQuery("");
              setStatusFilter("all");
            } else {
              setModalTarget(null);
              setIsModalOpen(true);
            }
          }}
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredWindows.map((item) => (
            <MaintenanceCard
              key={item.id}
              window={item}
              onSelect={(w) => setDrawerTarget(w)}
              onStart={(id) => startMutation.mutate(id)}
              onComplete={(id) => completeMutation.mutate(id)}
              isStarting={startMutation.isPending}
              isCompleting={completeMutation.isPending}
            />
          ))}
        </div>
      ) : (
        <MaintenanceTableView
          windows={filteredWindows}
          selectedIds={selectedIds}
          selectedWindowId={drawerTarget?.id}
          density={density}
          onToggleSelect={handleToggleSelect}
          onSelectAll={handleSelectAll}
          onSelect={(w) => setDrawerTarget(w)}
          onStart={(id) => startMutation.mutate(id)}
          onComplete={(id) => completeMutation.mutate(id)}
          onCancel={(id) => cancelMutation.mutate(id)}
          onEdit={(w) => {
            setModalTarget(w);
            setIsModalOpen(true);
          }}
          onRequestDelete={(w) => setDeleteTarget(w)}
        />
      )}

      <MaintenanceWindowModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setModalTarget(null);
        }}
        onSubmit={async (payload) => {
          if (modalTarget) {
            await updateMutation.mutateAsync({ id: modalTarget.id, data: payload });
          } else {
            await createMutation.mutateAsync(payload);
          }
        }}
        initialData={modalTarget}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
      />

      <MaintenanceDetailDrawer
        isOpen={!!drawerTarget}
        onClose={() => setDrawerTarget(null)}
        window={drawerTarget}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => hasPrev && setDrawerTarget(filteredWindows[drawerIndex - 1])}
        onNext={() => hasNext && setDrawerTarget(filteredWindows[drawerIndex + 1])}
        onStart={(id) => startMutation.mutate(id)}
        onComplete={(id) => completeMutation.mutate(id)}
        onCancel={(id) => cancelMutation.mutate(id)}
        onEdit={(w) => {
          setModalTarget(w);
          setIsModalOpen(true);
        }}
        onRequestDelete={(w) => setDeleteTarget(w)}
        onAddUpdate={async (id, message, status) => {
          await addUpdateMutation.mutateAsync({ id, message, status });
        }}
        isStarting={startMutation.isPending}
        isCompleting={completeMutation.isPending}
        isCancelling={cancelMutation.isPending}
      />

      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={deleteTarget?.title || "esta ventana"}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedIds.size} ventanas de mantenimiento`}
        isDeleting={bulkMutation.isPending}
        onConfirm={() =>
          bulkMutation.mutate({ action: "delete", ids: Array.from(selectedIds) })
        }
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
