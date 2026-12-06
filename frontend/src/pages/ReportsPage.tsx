import { useLinkedResource } from "../hooks/useLinkedResource";
import { useUrlFilter } from "../hooks/useUrlFilter";
import AdminButton from "../components/common/AdminButton";
import { useAuthStore } from "../store/authStore";
import React, { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import type { ReportItem, CreateReportData, ReportType } from "../types/reports";
import EmptyState from "../components/common/EmptyState";
import ConfirmDelete from "../components/common/ConfirmDelete";
import { NOCPageHeader, NOCBulkActionBar } from "../components/common/noc";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  ModuleToolbar,
  type ToolbarStatusChip,
} from "../components/common/module";
import { useClientPagination } from "../hooks/useClientPagination";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  usePersistentDensity,
  usePersistentViewMode,
} from "../hooks/usePersistentViewMode";
import ReportTableView from "../components/reports/ReportTableView";
import ReportCard from "../components/reports/ReportCard";
import ReportDetailDrawer from "../components/reports/ReportDetailDrawer";
import CreateReportModal from "../components/reports/CreateReportModal";
import { FileText, Plus, Trash2 } from "lucide-react";

const REPORT_TYPES: { id: "all" | ReportType; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "sla", label: "Disponibilidad medida" },
  { id: "availability", label: "Disponibilidad" },
  { id: "incidents", label: "Incidentes" },
  { id: "trends", label: "Tendencias" },
  { id: "ssl", label: "SSL" },
  { id: "summary", label: "Resumen Ejecutivo" },
];

export default function ReportsPage() {
  const organizationId = useAuthStore((state) => state.user?.organization?.id);
  const queryClient = useQueryClient();

  const [selectedReport, setSelectedReport] = useState<ReportItem | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ReportItem | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [reportStatusFilter, setReportStatusFilter] = useUrlFilter("status", [
    "all",
    "pending",
    "generating",
    "completed",
    "failed",
  ] as const);
  const [typeFilter, setTypeFilter] = useUrlFilter("type", [
    "all",
    "sla",
    "availability",
    "ssl",
    "incidents",
    "trends",
    "summary",
  ] as const);
  const [viewMode, setViewMode] = usePersistentViewMode("reports", "table");
  const [density, setDensity] = usePersistentDensity("reports", "compact");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const autoRefresh = useAutoRefresh({
    scopeKey: "management",
    intervalSeconds: 30,
    initialEnabled: true,
  });

  const { data: reports, isLoading } = useQuery<ReportItem[]>({
    queryKey: ["reports-list", organizationId],
    queryFn: async () => {
      const response = await api.get("reports/");
      return (response.data?.data || []) as ReportItem[];
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: CreateReportData) => {
      const response = await api.post("reports/", payload);
      return response.data?.data as ReportItem;
    },
    onSuccess: (newReport) => {
      queryClient.invalidateQueries({ queryKey: ["reports-list", organizationId] });
      setShowCreateModal(false);
      if (newReport) setSelectedReport(newReport);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`reports/${id}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reports-list", organizationId] });
      if (selectedReport?.id === deleteTarget?.id) setSelectedReport(null);
      setDeleteTarget(null);
    },
  });

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBulkDeleting(true);
    try {
      await api.post("reports/bulk-action/", {
        action: "delete",
        report_ids: selectedIds,
      });
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      queryClient.invalidateQueries({ queryKey: ["reports-list", organizationId] });
    } catch (err) {
      console.error("Error in bulk delete:", err);
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleExportCSV = async (reportId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      const response = await api.get(`reports/${reportId}/export/csv/`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(
        new Blob([response.data], { type: "text/csv;charset=utf-8;" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `reporte_${reportId.slice(0, 8)}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Error al exportar CSV:", err);
    }
  };

  const handleExportPDF = async (reportId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      const response = await api.get(`reports/${reportId}/export/pdf/`, {
        responseType: "blob",
      });
      const url = URL.createObjectURL(new Blob([response.data], { type: "text/html" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `reporte_${reportId.slice(0, 8)}.html`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Error al exportar informe HTML:", err);
    }
  };

  const allReports = useMemo(() => reports || [], [reports]);

  const filteredReports = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allReports.filter((report) => {
      if (
        q &&
        !report.title.toLowerCase().includes(q) &&
        !report.report_type.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (typeFilter !== "all" && report.report_type !== typeFilter) return false;
      if (reportStatusFilter !== "all" && report.status !== reportStatusFilter) return false;
      return true;
    });
  }, [allReports, searchTerm, typeFilter, reportStatusFilter]);

  const handleToggleSelect = (report: ReportItem) => {
    setSelectedIds((prev) =>
      prev.includes(report.id) ? prev.filter((id) => id !== report.id) : [...prev, report.id]
    );
  };

  const handleSelectAllToggle = () => {
    if (filteredReports.length === 0) return;
    if (selectedIds.length === filteredReports.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredReports.map((r) => r.id));
    }
  };

  const selectedIndex = selectedReport
    ? filteredReports.findIndex((r) => r.id === selectedReport.id)
    : -1;
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < filteredReports.length - 1;

  const completedReportsCount = allReports.filter((r) => r.status === "completed").length;
  const generatingReportsCount = allReports.filter((r) => r.status === "generating").length;
  const pendingReportsCount = allReports.filter((r) => r.status === "pending").length;
  const failedReportsCount = allReports.filter((r) => r.status === "failed").length;

  const statusChips: ToolbarStatusChip[] = [
    {
      key: "all",
      label: `Todos ${allReports.length}`,
      count: allReports.length,
      tone: "neutral",
    },
    {
      key: "completed",
      label: `Completados ${completedReportsCount}`,
      count: completedReportsCount,
      tone: "success",
    },
    {
      key: "generating",
      label: `Generando ${generatingReportsCount}`,
      count: generatingReportsCount,
      tone: "warning",
      hideWhenZero: true,
    },
    {
      key: "pending",
      label: `Pendientes ${pendingReportsCount}`,
      count: pendingReportsCount,
      tone: "info",
      hideWhenZero: true,
    },
    {
      key: "failed",
      label: `Fallidos ${failedReportsCount}`,
      count: failedReportsCount,
      tone: "danger",
    },
  ];

  const reportsPagination = useClientPagination(filteredReports, 25);

  useLinkedResource(reports, selectedReport, setSelectedReport);

  return (
    <div className="compact-workspace space-y-6 animate-in fade-in duration-300 font-sans">
      <NOCPageHeader
        queryKeys={["reports-list"]}
        title="Reportes SLA & Métricas"
        badgeText="AUDITORÍA & SLA"
        description="Informes de disponibilidad basados en comprobaciones observadas. Exporta CSV o Informe imprimible (HTML); no equivalen a una certificación de SLA contractual."
        icon={<FileText size={26} />}
        autoRefresh={{
          enabled: autoRefresh.enabled,
          countdown: autoRefresh.countdown,
          onToggle: autoRefresh.toggle,
        }}
        actions={
          <AdminButton
            capability="reports.create"
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 bg-accent text-accent-fg font-semibold px-4 py-2 rounded-full text-xs hover:opacity-90 transition-all shadow-sm cursor-pointer"
          >
            <Plus size={15} />
            <span>Nuevo reporte</span>
          </AdminButton>
        }
      />

      <ModuleToolbar
        testId="reports-toolbar"
        search={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar informes por título o tipo..."
        statusFilter={reportStatusFilter}
        onStatusFilterChange={(val) =>
          setReportStatusFilter(
            val as "all" | "pending" | "generating" | "completed" | "failed"
          )
        }
        statusChips={statusChips}
        activeFiltersCount={typeFilter !== "all" ? 1 : 0}
        onResetFilters={() => {
          setTypeFilter("all");
          setReportStatusFilter("all");
        }}
        filterContent={
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono mb-1.5">
              Tipo de informe
            </span>
            <div className="grid grid-cols-1 gap-1">
              {REPORT_TYPES.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                    typeFilter === opt.id
                      ? "bg-accent-green/15 border-accent-green/40 text-accent-green font-semibold"
                      : "bg-bg-dark border-border-base text-text-muted hover:text-text-main"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
        density={density}
        onDensityChange={setDensity}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      <NOCBulkActionBar
        selectedCount={selectedIds.length}
        onClearSelection={() => setSelectedIds([])}
        itemLabel="reportes"
        actions={
          <AdminButton
            capability="reports.delete"
            type="button"
            onClick={() => setConfirmBulkDelete(true)}
            disabled={bulkDeleting}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-down text-accent-fg font-semibold rounded-full text-xs hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer"
          >
            <Trash2 size={13} />
            {bulkDeleting ? "Eliminando..." : "Eliminar seleccionados"}
          </AdminButton>
        }
      />

      {isLoading ? (
        <ModuleListSkeleton
          viewMode={viewMode}
          density={density}
          columns={4}
          label="Cargando reportes..."
        />
      ) : filteredReports.length > 0 ? (
        <>
          {viewMode === "table" ? (
            <ReportTableView
              reports={reportsPagination.pageItems}
              selectedIds={selectedIds}
              selectedReportId={selectedReport?.id}
              density={density}
              onToggleSelect={handleToggleSelect}
              onSelectAllToggle={handleSelectAllToggle}
              onSelectReport={(report) => setSelectedReport(report)}
              onDelete={(report) => setDeleteTarget(report)}
              onExportCSV={handleExportCSV}
              onExportPDF={handleExportPDF}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {reportsPagination.pageItems.map((report) => (
                <ReportCard
                  key={report.id}
                  report={report}
                  isSelected={selectedIds.includes(report.id)}
                  onToggleSelect={handleToggleSelect}
                  onSelectReport={(r) => setSelectedReport(r)}
                  onDelete={(r) => setDeleteTarget(r)}
                  onExportCSV={handleExportCSV}
                  onExportPDF={handleExportPDF}
                />
              ))}
            </div>
          )}
          <DirectoryPagination directory={reportsPagination.directory} />
        </>
      ) : (
        <EmptyState
          capability="reports.create"
          icon={FileText}
          title="No se encontraron reportes"
          description={
            searchTerm || typeFilter !== "all" || reportStatusFilter !== "all"
              ? "No hay informes que coincidan con los filtros actuales."
              : "Genera tu primer informe de disponibilidad medida, SSL, incidentes o tendencias."
          }
          actionLabel={
            searchTerm || typeFilter !== "all" || reportStatusFilter !== "all"
              ? "Limpiar filtros"
              : "Generar reporte"
          }
          onAction={() => {
            if (searchTerm || typeFilter !== "all" || reportStatusFilter !== "all") {
              setSearchTerm("");
              setTypeFilter("all");
              setReportStatusFilter("all");
            } else {
              setShowCreateModal(true);
            }
          }}
        />
      )}

      <ReportDetailDrawer
        report={selectedReport}
        isOpen={!!selectedReport}
        onClose={() => setSelectedReport(null)}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => hasPrev && setSelectedReport(filteredReports[selectedIndex - 1])}
        onNext={() => hasNext && setSelectedReport(filteredReports[selectedIndex + 1])}
        onExportCSV={handleExportCSV}
        onExportPDF={handleExportPDF}
      />

      <CreateReportModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={(payload) => createMutation.mutate(payload)}
        isSubmitting={createMutation.isPending}
      />

      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={deleteTarget?.title || "este reporte"}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedIds.length} reportes seleccionados`}
        isDeleting={bulkDeleting}
        onConfirm={handleBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
