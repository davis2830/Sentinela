import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api";
import { useAuthStore } from "../store/authStore";
import { useClientPagination } from "../hooks/useClientPagination";
import { usePersistentDensity, usePersistentViewMode } from "../hooks/usePersistentViewMode";
import EmptyState from "../components/common/EmptyState";
import NOCPageHeader from "../components/common/noc/NOCPageHeader";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  ModuleToolbar,
  RelativeTime,
  ResourceDetailDrawer,
  StatusPill,
  TABLE_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  formatExactDate,
  formatUserDateTime,
  getTableRowClass,
  type ToolbarStatusChip,
} from "../components/common/module";
import { FileCode2, ShieldAlert } from "lucide-react";

interface AuditLogItem {
  id: string;
  user_email: string;
  action: string;
  module: string;
  result: string;
  ip_address: string;
  description: string;
  timestamp: string;
  metadata: Record<string, unknown>;
}

const MODULE_OPTIONS = [
  { id: "", label: "Todos los módulos" },
  { id: "monitoring", label: "Monitoreo" },
  { id: "status_page", label: "Página de estado" },
  { id: "alerts", label: "Alertas" },
  { id: "incidents", label: "Incidentes" },
  { id: "notifications", label: "Notificaciones" },
  { id: "accounts", label: "Cuentas y seguridad" },
];

export default function AuditLogsPage() {
  const organizationId = useAuthStore((s) => s.user?.organization?.id);
  const [moduleFilter, setModuleFilter] = useState("");
  const [resultFilter, setResultFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);
  const [density, setDensity] = usePersistentDensity("audit_logs", "compact");
  const [viewMode, setViewMode] = usePersistentViewMode("audit_logs", "table");

  const { data: auditLogs, isLoading } = useQuery<AuditLogItem[]>({
    queryKey: ["audit-logs", organizationId, moduleFilter],
    queryFn: async () => {
      const param = moduleFilter ? `?module=${moduleFilter}` : "";
      const response = await api.get(`audit-logs/${param}`);
      return (response.data?.data || []) as AuditLogItem[];
    },
  });

  const allLogs = useMemo(() => auditLogs || [], [auditLogs]);
  const totalCount = allLogs.length;
  const successCount = useMemo(
    () => allLogs.filter((l) => l.result === "success").length,
    [allLogs]
  );
  const failureCount = totalCount - successCount;
  const uniqueUsers = useMemo(
    () => new Set(allLogs.map((l) => l.user_email).filter(Boolean)).size,
    [allLogs]
  );
  const uniqueModules = useMemo(
    () => new Set(allLogs.map((l) => l.module).filter(Boolean)).size,
    [allLogs]
  );
  const successRate =
    totalCount > 0 ? Math.round((successCount / totalCount) * 1000) / 10 : 100.0;

  const filteredLogs = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return allLogs.filter((log) => {
      if (resultFilter === "success" && log.result !== "success") return false;
      if (resultFilter === "failure" && log.result === "success") return false;
      if (!term) return true;
      return (
        (log.user_email && log.user_email.toLowerCase().includes(term)) ||
        (log.action && log.action.toLowerCase().includes(term)) ||
        (log.description && log.description.toLowerCase().includes(term)) ||
        (log.ip_address && log.ip_address.toLowerCase().includes(term)) ||
        (log.module && log.module.toLowerCase().includes(term))
      );
    });
  }, [allLogs, resultFilter, searchTerm]);

  const { pageItems, directory } = useClientPagination(filteredLogs, 25);

  const statusChips: ToolbarStatusChip[] = [
    { key: "all", label: "Todos", count: totalCount, tone: "neutral" },
    { key: "success", label: "Éxito", count: successCount, tone: "success" },
    {
      key: "failure",
      label: "Fallos",
      count: failureCount,
      tone: "danger",
      pulse: failureCount > 0,
    },
  ];

  const activeFiltersCount = moduleFilter ? 1 : 0;

  const handleResetFilters = () => {
    setSearchTerm("");
    setModuleFilter("");
    setResultFilter("all");
  };

  const selectedIndex = selectedLog
    ? pageItems.findIndex((l) => l.id === selectedLog.id)
    : -1;

  return (
    <div className="compact-workspace space-y-5 font-sans pb-12 animate-in fade-in duration-300">
      <NOCPageHeader
        queryKeys={["audit-logs"]}
        title="Registros de auditoría"
        description="Trazabilidad de eventos, cambios de configuración y accesos al sistema."
        icon={<ShieldAlert size={22} />}
      />

      {/* Compact KPI Strip (~64px) */}
      <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Eventos registrados</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">{totalCount}</span>
            <span className="text-xs text-muted">en consulta</span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Operaciones exitosas</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-ok tabular-nums">
              {totalCount > 0 && totalCount < 10
                ? `${successCount} de ${totalCount}`
                : `${successRate}%`}
            </span>
            <span className={`text-xs ${failureCount > 0 ? "text-down" : "text-muted"}`}>
              {failureCount} fallos
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Actores únicos</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">{uniqueUsers}</span>
            <span className="text-xs text-muted">cuentas y sistema</span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Módulos auditados</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">{uniqueModules}</span>
            <span className="text-xs text-muted">retención 90 días</span>
          </div>
        </div>
      </div>

      <ModuleToolbar
        testId="audit-logs-toolbar"
        search={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por usuario, acción, IP o descripción..."
        searchAriaLabel="Buscar registros de auditoría"
        statusFilter={resultFilter}
        onStatusFilterChange={setResultFilter}
        statusChips={statusChips}
        activeFiltersCount={activeFiltersCount}
        onResetFilters={handleResetFilters}
        density={density}
        onDensityChange={setDensity}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        filterContent={
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted">Módulo</span>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="w-full rounded-xl bg-surface-2 border border-border-input px-3 py-1.5 text-xs text-fg focus-visible:outline-none focus-visible:border-accent"
            >
              {MODULE_OPTIONS.map((opt) => (
                <option key={opt.id || "all"} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        }
      />

      {isLoading ? (
        <ModuleListSkeleton
          viewMode={viewMode}
          density={density}
          count={8}
          columns={4}
          hasCheckbox={false}
          label="Cargando registros de auditoría..."
        />
      ) : pageItems.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title={
            searchTerm || moduleFilter || resultFilter !== "all"
              ? "No se encontraron registros con los filtros aplicados"
              : "No hay eventos de auditoría registrados"
          }
          description={
            searchTerm || moduleFilter || resultFilter !== "all"
              ? "Prueba cambiando el término de búsqueda o restablece los filtros."
              : "Los registros de auditoría aparecerán conforme los usuarios interactúen con el sistema."
          }
          actionLabel={
            searchTerm || moduleFilter || resultFilter !== "all" ? "Limpiar filtros" : undefined
          }
          onAction={handleResetFilters}
        />
      ) : viewMode === "table" ? (
        <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`${TABLE_HEAD_ROW} border-b border-border text-muted font-medium`}>
                  <th className={`${TABLE_HEAD_CELL} w-full`}>Acción / Evento</th>
                  <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Actor</th>
                  <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Módulo</th>
                  <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Resultado</th>
                  <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Fecha</th>
                  <th className={`${TABLE_HEAD_CELL} text-right whitespace-nowrap`}>IP origen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50 font-sans">
                {pageItems.map((log) => {
                  const isSuccess = log.result === "success";
                  return (
                    <tr
                      key={log.id}
                      tabIndex={0}
                      onClick={() => setSelectedLog(log)}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          setSelectedLog(log);
                        }
                      }}
                      className={`${getTableRowClass(density)} [&_td]:py-0 border-l-2 ${
                        isSuccess ? "border-l-ok" : "border-l-down"
                      } group cursor-pointer transition-colors hover:bg-surface-2/60 focus-visible:outline-none focus-visible:bg-surface-2/80`}
                    >
                      <td className={`${TABLE_CELL} w-full max-w-0`}>
                        <div className="py-1 min-w-0">
                          <div className="text-sm font-medium text-fg group-hover:text-accent transition-colors truncate">
                            {log.description || log.action}
                          </div>
                          {density === "comfortable" && log.description && (
                            <div className="text-xs font-mono text-muted truncate">
                              {log.action}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className={`${TABLE_CELL} whitespace-nowrap text-xs font-medium text-fg`}>
                        {log.user_email || "Sistema"}
                      </td>
                      <td className={`${TABLE_CELL} whitespace-nowrap`}>
                        <span className="capitalize px-2 py-0.5 bg-surface-2 border border-border rounded-full font-medium text-xs text-muted">
                          {log.module}
                        </span>
                      </td>
                      <td className={`${TABLE_CELL} whitespace-nowrap`}>
                        <StatusPill
                          tone={isSuccess ? "success" : "danger"}
                          shape={isSuccess ? "check" : "error"}
                          label={isSuccess ? "Éxito" : "Fallo"}
                          size="xs"
                        />
                      </td>
                      <td className={`${TABLE_CELL} whitespace-nowrap text-xs text-muted tabular-nums`}>
                        <RelativeTime value={log.timestamp} />
                      </td>
                      <td className={`${TABLE_CELL} whitespace-nowrap text-right font-mono text-xs text-muted`}>
                        {log.ip_address || "127.0.0.1"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-[1400px] mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pageItems.map((log) => {
            const isSuccess = log.result === "success";
            return (
              <div
                key={log.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedLog(log)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setSelectedLog(log);
                  }
                }}
                className="group bg-surface border border-border hover:border-border-input rounded-2xl p-4 shadow-sm transition-colors cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <StatusPill
                      tone={isSuccess ? "success" : "danger"}
                      shape={isSuccess ? "check" : "error"}
                      label={isSuccess ? "Éxito" : "Fallo"}
                      size="xs"
                    />
                    <span className="capitalize px-2 py-0.5 bg-surface-2 border border-border rounded-full text-xs text-muted">
                      {log.module}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-fg group-hover:text-accent transition-colors line-clamp-2">
                    {log.description || log.action}
                  </h3>
                  <p className="text-xs font-mono text-muted truncate">
                    {log.user_email || "Sistema"}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-border/60 flex items-center justify-between text-xs text-muted">
                  <RelativeTime value={log.timestamp} />
                  <span className="font-mono">{log.ip_address || "127.0.0.1"}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="w-full max-w-[1400px] mx-auto">
        <DirectoryPagination directory={directory} />
      </div>

      {selectedLog && (
        <ResourceDetailDrawer
          focusKey={selectedLog.id}
          ariaLabel={`Detalle de evento ${selectedLog.action}`}
          title={selectedLog.description || selectedLog.action || "Detalle de auditoría"}
          status={{
            label: selectedLog.result === "success" ? "Éxito" : "Fallo",
            tone: selectedLog.result === "success" ? "success" : "danger",
            shape: selectedLog.result === "success" ? "check" : "error",
          }}
          hasPrev={selectedIndex > 0}
          hasNext={selectedIndex >= 0 && selectedIndex < pageItems.length - 1}
          onPrev={() => {
            if (selectedIndex > 0) setSelectedLog(pageItems[selectedIndex - 1]);
          }}
          onNext={() => {
            if (selectedIndex >= 0 && selectedIndex < pageItems.length - 1) {
              setSelectedLog(pageItems[selectedIndex + 1]);
            }
          }}
          prevLabel="Evento anterior"
          nextLabel="Siguiente evento"
          onClose={() => setSelectedLog(null)}
          headerExtra={
            <div className="flex items-center gap-2 font-mono text-xs text-muted">
              <span className="text-accent">{selectedLog.user_email || "Sistema"}</span>
              <span>·</span>
              <span>{selectedLog.ip_address || "127.0.0.1"}</span>
            </div>
          }
        >
          <div className="space-y-4 font-sans">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-surface-2/60 border border-border rounded-xl p-3">
                <div className="text-xs text-muted">Módulo</div>
                <div className="text-xs font-semibold text-fg mt-0.5 capitalize truncate">
                  {selectedLog.module}
                </div>
              </div>
              <div className="bg-surface-2/60 border border-border rounded-xl p-3">
                <div className="text-xs text-muted">Acción</div>
                <div className="text-xs font-semibold font-mono text-accent mt-0.5 truncate">
                  {selectedLog.action}
                </div>
              </div>
              <div className="bg-surface-2/60 border border-border rounded-xl p-3">
                <div className="text-xs text-muted">IP origen</div>
                <div className="text-xs font-semibold font-mono text-fg mt-0.5 truncate">
                  {selectedLog.ip_address || "127.0.0.1"}
                </div>
              </div>
              <div className="bg-surface-2/60 border border-border rounded-xl p-3">
                <div className="text-xs text-muted">Fecha y hora</div>
                <div
                  className="text-xs font-medium text-fg mt-0.5 truncate"
                  title={formatExactDate(selectedLog.timestamp)}
                >
                  {formatUserDateTime(selectedLog.timestamp)}
                </div>
              </div>
            </div>

            <div className="bg-surface-2/50 border border-border rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3 border-b border-border/50 pb-2">
                <span className="text-muted font-medium">ID de registro</span>
                <span className="font-mono text-fg truncate">{selectedLog.id}</span>
              </div>
              <div className="flex justify-between gap-3 border-b border-border/50 pb-2">
                <span className="text-muted font-medium">Timestamp exacto</span>
                <span
                  className="font-mono text-fg text-right"
                  title={formatExactDate(selectedLog.timestamp)}
                >
                  {formatExactDate(selectedLog.timestamp)}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-b border-border/50 pb-2">
                <span className="text-muted font-medium">Actor / Email</span>
                <span className="font-semibold text-accent">
                  {selectedLog.user_email || "Sistema (Automático)"}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted font-medium">Dirección IP</span>
                <span className="font-mono text-fg">{selectedLog.ip_address || "127.0.0.1"}</span>
              </div>
            </div>

            <div className="bg-surface-2/50 border border-border rounded-2xl p-4 space-y-2">
              <h4 className="text-xs font-semibold text-fg flex items-center gap-1.5">
                <FileCode2 size={14} className="text-accent" />
                Metadatos del evento (JSON)
              </h4>
              {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 ? (
                <pre className="p-3.5 bg-surface border border-border rounded-xl text-xs font-mono text-muted overflow-x-auto leading-relaxed max-h-[350px]">
                  {JSON.stringify(selectedLog.metadata, null, 2)}
                </pre>
              ) : (
                <p className="text-xs text-muted">
                  No hay metadatos adicionales asociados a este evento.
                </p>
              )}
            </div>
          </div>
        </ResourceDetailDrawer>
      )}
    </div>
  );
}
