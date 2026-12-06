import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
import { useClientPagination } from "../../hooks/useClientPagination";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  RelativeTime,
  StatusPill,
} from "../common/module";
import {
  Activity,
  AlertTriangle,
  Bell,
  Clock,
  Edit2,
  Globe,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

interface AuditLogItem {
  id: string;
  action: string;
  module: string;
  result: "success" | "failure";
  ip_address: string | null;
  description: string;
  timestamp: string;
}

interface UserActivityTabProps {
  userId: string;
}

export default function UserActivityTab({ userId }: UserActivityTabProps) {
  const [searchTerm, setSearchTerm] = useState("");

  const {
    data: logs = [],
    isLoading,
    refetch,
    isFetching,
  } = useQuery<AuditLogItem[]>({
    queryKey: ["user-audit-logs", userId],
    queryFn: async () => {
      if (!userId) return [];
      const response = await api.get("audit-logs/", {
        params: { user_id: userId, limit: 100 },
      });
      return (response.data?.data || []) as AuditLogItem[];
    },
    enabled: !!userId,
  });

  const filteredLogs = useMemo(() => {
    if (!searchTerm.trim()) return logs;
    const q = searchTerm.toLowerCase();
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.module.toLowerCase().includes(q) ||
        (l.description || "").toLowerCase().includes(q) ||
        (l.ip_address || "").includes(q)
    );
  }, [logs, searchTerm]);

  const { pageItems, directory } = useClientPagination(filteredLogs, 25);

  const getActionIcon = (action: string) => {
    switch (action.toLowerCase()) {
      case "login":
        return <LogIn size={13} className="text-ok" />;
      case "logout":
        return <LogOut size={13} className="text-warn" />;
      case "create":
        return <Plus size={13} className="text-accent" />;
      case "update":
        return <Edit2 size={13} className="text-accent" />;
      case "delete":
        return <Trash2 size={13} className="text-down" />;
      case "incident_created":
      case "incident_resolved":
        return <AlertTriangle size={13} className="text-down" />;
      case "alert_acknowledged":
      case "alert_resolved":
        return <Bell size={13} className="text-warn" />;
      default:
        return <Activity size={13} className="text-muted" />;
    }
  };

  return (
    <div className="bg-surface border border-border rounded-2xl p-6 shadow-sm space-y-5">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="text-base font-semibold text-fg flex items-center gap-2">
            <Activity size={18} className="text-accent" />
            Bitácora de actividad del usuario
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Registro de acciones administrativas, autenticaciones y operaciones ejecutadas.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              placeholder="Buscar acción, módulo..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-surface-2 border border-border-input rounded-full pl-8 pr-3 py-1.5 text-xs text-fg placeholder:text-muted focus-visible:outline-none focus-visible:border-accent"
            />
          </div>

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="p-2 rounded-full border border-border-input bg-surface hover:border-accent text-muted hover:text-fg transition-colors shrink-0 cursor-pointer"
            title="Actualizar bitácora"
            aria-label="Actualizar bitácora"
          >
            <RefreshCw size={13} className={isFetching ? "animate-spin text-accent" : ""} />
          </button>
        </div>
      </div>

      {isLoading ? (
        <ModuleListSkeleton
          embedded
          viewMode="table"
          density="compact"
          count={5}
          columns={2}
          hasCheckbox={false}
          label="Cargando registros de auditoría..."
        />
      ) : pageItems.length === 0 ? (
        <div className="py-12 text-center text-xs text-muted">
          {searchTerm
            ? "No hay registros que coincidan con la búsqueda."
            : "No hay eventos de auditoría registrados para esta cuenta."}
        </div>
      ) : (
        <div className="space-y-2">
          {pageItems.map((log) => (
            <div
              key={log.id}
              className="p-3.5 bg-surface-2/60 border border-border rounded-xl flex items-center justify-between gap-4 text-xs font-sans transition-colors hover:border-border-input"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-surface border border-border flex items-center justify-center shrink-0">
                  {getActionIcon(log.action)}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-fg font-mono text-xs uppercase tracking-wider">
                      {log.action.replace("_", " ")}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-mono bg-surface border border-border text-muted">
                      {log.module}
                    </span>
                  </div>

                  <p className="text-xs text-muted truncate mt-0.5" title={log.description}>
                    {log.description || "Acción ejecutada en el sistema."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 text-xs text-muted">
                {log.ip_address && (
                  <span className="hidden md:inline-flex items-center gap-1 font-mono">
                    <Globe size={11} />
                    {log.ip_address}
                  </span>
                )}

                <span className="inline-flex items-center gap-1">
                  <Clock size={11} />
                  <RelativeTime value={log.timestamp} />
                </span>

                <StatusPill
                  tone={log.result === "success" ? "success" : "danger"}
                  shape={log.result === "success" ? "check" : "error"}
                  label={log.result === "success" ? "Éxito" : "Fallo"}
                  size="xs"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <DirectoryPagination directory={directory} />
    </div>
  );
}
