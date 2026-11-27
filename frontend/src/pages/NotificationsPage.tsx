import { apiFailure } from "../services/errors";
import { useUrlFilter } from "../hooks/useUrlFilter";
import CompactModuleSummary from "../components/common/CompactModuleSummary";
import AdminButton from "../components/common/AdminButton";
import EmptyState from "../components/common/EmptyState";
import { useAuthStore } from "../store/authStore";
import React, { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import type {
  NotificationChannel,
  NotificationItem,
  NotificationStats,
  CreateChannelData,
  ChannelType,
} from "../types/notifications";
import ChannelForm from "../components/notifications/ChannelForm";
import ChannelTableView from "../components/notifications/ChannelTableView";
import ChannelDetailDrawer from "../components/notifications/ChannelDetailDrawer";
import ConfirmDelete from "../components/common/ConfirmDelete";
import { NOCPageHeader, NOCBulkActionBar } from "../components/common/noc";
import {
  ModuleToolbar,
  RelativeTime,
  StatusPill,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  type ToolbarStatusChip,
} from "../components/common/module";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  usePersistentDensity,
  usePersistentViewMode,
} from "../hooks/usePersistentViewMode";
import {
  Send,
  Plus,
  Loader2,
  Trash2,
  Play,
  RotateCcw,
  MessageSquare,
  Mail,
  Bell,
  Radio,
  Webhook as WebhookIcon,
  Power,
  Pencil,
  Copy,
  Check,
  FileCode2,
  Moon,
  Gauge,
} from "lucide-react";

const TYPE_ICONS: Record<ChannelType, import("lucide-react").LucideIcon> = {
  telegram: Send,
  slack: MessageSquare,
  teams: Bell,
  discord: Radio,
  email: Mail,
  webhook: WebhookIcon,
};

const CHANNEL_TYPE_FILTERS: { id: "all" | ChannelType; label: string }[] = [
  { id: "all", label: "Todos los tipos" },
  { id: "telegram", label: "Telegram" },
  { id: "slack", label: "Slack" },
  { id: "teams", label: "Microsoft Teams" },
  { id: "discord", label: "Discord" },
  { id: "email", label: "Correo SMTP" },
  { id: "webhook", label: "Webhook HTTP" },
];

export default function NotificationsPage() {
  const organizationId = useAuthStore((state) => state.user?.organization?.id);
  const queryClient = useQueryClient();

  const [viewMode, setViewMode] = usePersistentViewMode("notifications_channels_view", "table");
  const [density, setDensity] = usePersistentDensity("notifications", "compact");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useUrlFilter("type", [
    "all",
    "active",
    "inactive",
    "email",
    "slack",
    "teams",
    "discord",
    "telegram",
    "webhook",
  ] as const);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingChannel, setEditingChannel] = useState<NotificationChannel | null>(null);
  const [inspectingChannel, setInspectingChannel] = useState<NotificationChannel | null>(null);
  const [deleteChannel, setDeleteChannel] = useState<NotificationChannel | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [logStatusFilter, setLogStatusFilter] = useUrlFilter("status", [
    "all",
    "sent",
    "failed",
  ] as const);

  const autoRefresh = useAutoRefresh({
    scopeKey: "management",
    intervalSeconds: 30,
    initialEnabled: true,
  });

  const { data: stats } = useQuery<NotificationStats>({
    queryKey: ["notification-stats", organizationId],
    queryFn: async () => {
      const response = await api.get("notifications/stats/");
      return response.data?.data as NotificationStats;
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const { data: channels = [], isLoading: isLoadingChannels } = useQuery<NotificationChannel[]>({
    queryKey: ["notification-channels", organizationId],
    queryFn: async () => {
      const response = await api.get("notifications/channels/");
      return (response.data?.data || []) as NotificationChannel[];
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const { data: deliveryLogs = [], isLoading: isLoadingLogs } = useQuery<NotificationItem[]>({
    queryKey: ["notification-logs", organizationId],
    queryFn: async () => {
      const response = await api.get("notifications/");
      return (response.data?.data || []) as NotificationItem[];
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  const saveMutation = useMutation({
    mutationFn: async (data: CreateChannelData) => {
      if (editingChannel) {
        await api.patch(`notifications/channels/${editingChannel.id}/`, data);
      } else {
        await api.post("notifications/channels/", data);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notification-channels", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
      setShowForm(false);
      setEditingChannel(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`notifications/channels/${id}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notification-channels", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
      if (inspectingChannel?.id === deleteChannel?.id) setInspectingChannel(null);
      setSelectedIds((prev) => prev.filter((item) => item !== deleteChannel?.id));
      setDeleteChannel(null);
    },
  });

  const handleToggleEnable = async (channel: NotificationChannel) => {
    try {
      await api.patch(`notifications/channels/${channel.id}/`, {
        enabled: !channel.enabled,
      });
      queryClient.invalidateQueries({ queryKey: ["notification-channels", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
    } catch (caughtError: unknown) {
      console.error("Error toggling channel enabled state", apiFailure(caughtError));
    }
  };

  const handleTestChannel = async (channel: NotificationChannel) => {
    setTestingChannelId(channel.id);
    try {
      await api.post(`notifications/channels/${channel.id}/test/`);
      queryClient.invalidateQueries({ queryKey: ["notification-logs", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
    } catch (caughtError: unknown) {
      console.error("Error sending test notification", apiFailure(caughtError));
    } finally {
      setTestingChannelId(null);
    }
  };

  const handleRetryNotification = async (notificationId: string) => {
    setRetryingLogId(notificationId);
    try {
      await api.post(`notifications/${notificationId}/retry/`);
      queryClient.invalidateQueries({ queryKey: ["notification-logs", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
    } catch (caughtError: unknown) {
      console.error("Error retrying notification", apiFailure(caughtError));
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleBulkAction = async (action: "enable" | "disable" | "test" | "delete") => {
    if (selectedIds.length === 0) return;
    try {
      await api.post("notifications/channels/bulk-action/", {
        action,
        channel_ids: selectedIds,
      });
      queryClient.invalidateQueries({ queryKey: ["notification-channels", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-logs", organizationId] });
      queryClient.invalidateQueries({ queryKey: ["notification-stats", organizationId] });
      if (action === "delete") {
        setSelectedIds([]);
        setConfirmBulkDelete(false);
      }
    } catch (caughtError: unknown) {
      console.error("Error executing bulk action", apiFailure(caughtError));
    }
  };

  const handleExportCSV = async () => {
    try {
      const response = await api.get("notifications/export-csv/", { responseType: "blob" });
      const blob = new Blob([response.data], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `sentinel_notificaciones_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (caughtError: unknown) {
      console.error("Error exporting CSV", apiFailure(caughtError));
    }
  };

  const handleCopyEndpoint = (channel: NotificationChannel, e: React.MouseEvent) => {
    e.stopPropagation();
    let text: string;
    if (channel.channel_type === "telegram") text = channel.config?.chat_id || "";
    else if (channel.channel_type === "email") {
      text = Array.isArray(channel.config?.recipients)
        ? channel.config.recipients.join(", ")
        : channel.config?.recipients || "";
    } else text = channel.config?.webhook_url || "";

    if (text) {
      navigator.clipboard.writeText(text);
      setCopiedId(channel.id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const filteredChannels = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return channels.filter((ch) => {
      if (
        q &&
        !ch.name.toLowerCase().includes(q) &&
        !(ch.description || "").toLowerCase().includes(q) &&
        !ch.channel_type.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filterType === "all") return true;
      if (filterType === "active") return ch.enabled;
      if (filterType === "inactive") return !ch.enabled;
      return ch.channel_type === filterType;
    });
  }, [channels, searchTerm, filterType]);

  const filteredLogs = useMemo(() => {
    return deliveryLogs.filter((log) =>
      logStatusFilter === "all" ? true : log.status === logStatusFilter
    );
  }, [deliveryLogs, logStatusFilter]);

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (selectedIds.length === filteredChannels.length) setSelectedIds([]);
    else setSelectedIds(filteredChannels.map((c) => c.id));
  };

  const inspectingIndex = inspectingChannel
    ? filteredChannels.findIndex((c) => c.id === inspectingChannel.id)
    : -1;
  const hasPrev = inspectingIndex > 0;
  const hasNext = inspectingIndex >= 0 && inspectingIndex < filteredChannels.length - 1;

  const statusChips: ToolbarStatusChip[] = [
    {
      key: "active",
      label: "Activos",
      count: channels.filter((c) => c.enabled).length,
      tone: "success",
    },
    {
      key: "inactive",
      label: "Pausados",
      count: channels.filter((c) => !c.enabled).length,
      tone: "neutral",
    },
  ];

  const isTypeSubfilter = !["all", "active", "inactive"].includes(filterType);

  return (
    <div className="compact-workspace space-y-6 animate-in fade-in duration-300 font-sans">
      <NOCPageHeader
        queryKeys={["notification-stats", "notification-channels", "notification-logs"]}
        title="Notificaciones & Canales"
        badgeText="ENRUTAMIENTO MULTICANAL"
        description="Configura integraciones (Telegram, Slack, Teams, Discord, SMTP, Webhook) con severidad mínima, horario de silencio y límites por hora."
        icon={<Send size={26} />}
        autoRefresh={{
          enabled: autoRefresh.enabled,
          countdown: autoRefresh.countdown,
          onToggle: autoRefresh.toggle,
        }}
        actions={
          <AdminButton
            capability="notifications.create"
            type="button"
            onClick={() => {
              setEditingChannel(null);
              setShowForm(true);
            }}
            className="flex items-center gap-1.5 bg-accent-green text-black font-semibold px-4 py-2 rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 cursor-pointer"
          >
            <Plus size={15} />
            <span>Nuevo canal</span>
          </AdminButton>
        }
      />

      <CompactModuleSummary
        items={[
          { label: "Canales", value: stats?.total_channels ?? channels.length },
          { label: "Activos", value: stats?.enabled_channels ?? channels.filter((c) => c.enabled).length },
          { label: "Enviadas", value: stats?.total_sent ?? null },
          { label: "Fallidas", value: stats?.total_failed ?? null },
        ]}
      />

      <ModuleToolbar
        testId="notifications-toolbar"
        search={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar canales por nombre, descripción o tipo..."
        statusFilter={isTypeSubfilter ? "all" : filterType}
        onStatusFilterChange={(val) =>
          setFilterType(val as typeof filterType)
        }
        statusChips={statusChips}
        activeFiltersCount={isTypeSubfilter ? 1 : 0}
        onResetFilters={() => setFilterType("all")}
        filterContent={
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-text-dim font-mono mb-1.5">
              Tipo de integración
            </span>
            <div className="grid grid-cols-1 gap-1">
              {CHANNEL_TYPE_FILTERS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterType(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                    filterType === opt.id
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
        onExportCSV={handleExportCSV}
        canExport={deliveryLogs.length > 0}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      {isLoadingChannels ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="animate-spin text-accent-green" size={32} />
        </div>
      ) : filteredChannels.length === 0 ? (
        <EmptyState
          capability="notifications.create"
          icon={Send}
          title={
            searchTerm || filterType !== "all"
              ? "No se encontraron canales con estos filtros"
              : "No hay canales de notificación configurados"
          }
          description={
            searchTerm || filterType !== "all"
              ? "Prueba otra búsqueda o restablece los filtros."
              : "Agrega un canal de Telegram, Slack, Teams, Discord, Correo o Webhook para recibir alertas."
          }
          actionLabel={
            searchTerm || filterType !== "all" ? "Limpiar filtros" : "Nuevo canal"
          }
          onAction={() => {
            if (searchTerm || filterType !== "all") {
              setSearchTerm("");
              setFilterType("all");
            } else {
              setEditingChannel(null);
              setShowForm(true);
            }
          }}
        />
      ) : viewMode === "table" ? (
        <ChannelTableView
          channels={filteredChannels}
          selectedIds={selectedIds}
          selectedChannelId={inspectingChannel?.id}
          density={density}
          onToggleSelect={handleToggleSelect}
          onSelectAll={handleSelectAll}
          onOpenEdit={(c) => {
            setEditingChannel(c);
            setShowForm(true);
          }}
          onOpenDelete={(c) => setDeleteChannel(c)}
          onInspect={(c) => setInspectingChannel(c)}
          onTestChannel={handleTestChannel}
          onToggleEnable={handleToggleEnable}
          testingChannelId={testingChannelId}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredChannels.map((channel) => {
            const Icon = TYPE_ICONS[channel.channel_type] || WebhookIcon;
            const isTesting = testingChannelId === channel.id;
            return (
              <div
                key={channel.id}
                onClick={() => setInspectingChannel(channel)}
                className="bg-bg-card border border-border-base hover:border-border-accent rounded-2xl p-5 flex flex-col justify-between gap-4 cursor-pointer transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-accent-green/10 border border-accent-green/25 text-accent-green flex items-center justify-center shrink-0">
                        <Icon size={17} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-text-main truncate">
                          {channel.name}
                        </h3>
                        <span className="text-[11px] font-mono text-text-dim capitalize">
                          {channel.channel_type}
                        </span>
                      </div>
                    </div>
                    <StatusPill
                      size="xs"
                      label={channel.enabled ? "Activo" : "Pausado"}
                      tone={channel.enabled ? "success" : "muted"}
                      shape={channel.enabled ? "check" : "pause"}
                    />
                  </div>
                  {channel.description && (
                    <p className="text-xs text-text-dim line-clamp-2">{channel.description}</p>
                  )}
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-text-muted">
                    <span className="px-2 py-0.5 rounded-full bg-bg-dark border border-border-base">
                      ≥ {channel.min_severity}
                    </span>
                    {channel.quiet_hours_enabled && (
                      <span className="px-2 py-0.5 rounded-full bg-bg-dark border border-border-base inline-flex items-center gap-1 text-accent-purple">
                        <Moon size={10} /> {channel.quiet_hours_start}–{channel.quiet_hours_end}
                      </span>
                    )}
                    {channel.rate_limit_per_hour > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-bg-dark border border-border-base inline-flex items-center gap-1">
                        <Gauge size={10} /> {channel.rate_limit_per_hour}/h
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="pt-3 border-t border-border-base/60 flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={(e) => handleCopyEndpoint(channel, e)}
                    className="inline-flex items-center gap-1 text-xs text-text-dim hover:text-text-main cursor-pointer"
                  >
                    {copiedId === channel.id ? (
                      <Check size={12} className="text-accent-green" />
                    ) : (
                      <Copy size={12} />
                    )}
                    <span>{copiedId === channel.id ? "Copiado" : "Destino"}</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <AdminButton
                      capability="notifications.test"
                      type="button"
                      disabled={isTesting}
                      onClick={() => void handleTestChannel(channel)}
                      className="p-1.5 rounded-lg bg-bg-dark border border-border-base text-text-muted hover:text-accent-green cursor-pointer"
                      title="Probar canal"
                    >
                      {isTesting ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Play size={13} />
                      )}
                    </AdminButton>
                    <AdminButton
                      capability="notifications.update"
                      type="button"
                      onClick={() => {
                        setEditingChannel(channel);
                        setShowForm(true);
                      }}
                      className="p-1.5 rounded-lg bg-bg-dark border border-border-base text-text-muted hover:text-text-main cursor-pointer"
                      title="Editar canal"
                    >
                      <Pencil size={13} />
                    </AdminButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <NOCBulkActionBar
        selectedCount={selectedIds.length}
        onClearSelection={() => setSelectedIds([])}
        itemLabel="canales"
        actions={
          <div className="flex items-center gap-2">
            <AdminButton
              capability="notifications.update"
              type="button"
              onClick={() => void handleBulkAction("enable")}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-accent-green/10 hover:bg-accent-green hover:text-black text-accent-green border border-accent-green/30 rounded-full text-xs font-semibold transition-all cursor-pointer"
            >
              <Power size={13} /> Activar
            </AdminButton>
            <AdminButton
              capability="notifications.update"
              type="button"
              onClick={() => void handleBulkAction("disable")}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-dark hover:bg-bg-card text-text-muted hover:text-text-main border border-border-base rounded-full text-xs font-semibold transition-all cursor-pointer"
            >
              <Power size={13} /> Pausar
            </AdminButton>
            <AdminButton
              capability="notifications.test"
              type="button"
              onClick={() => void handleBulkAction("test")}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-500/10 hover:bg-sky-500 hover:text-black text-sky-400 border border-sky-500/30 rounded-full text-xs font-semibold transition-all cursor-pointer"
            >
              <Play size={13} /> Probar
            </AdminButton>
            <AdminButton
              capability="notifications.delete"
              type="button"
              onClick={() => setConfirmBulkDelete(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500 hover:text-white text-rose-400 border border-rose-500/30 rounded-full text-xs font-semibold transition-all cursor-pointer"
            >
              <Trash2 size={13} /> Eliminar
            </AdminButton>
          </div>
        }
      />

      {/* Recent Delivery Logs */}
      <div className="w-full max-w-[1400px] mx-auto bg-bg-card border border-border-base rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-base/60 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <FileCode2 size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-text-main">
                Historial de envíos (Delivery Logs)
              </h3>
              <p className="text-xs text-text-dim">
                Registro de despachos con código HTTP y tiempo de respuesta.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-bg-dark border border-border-base p-1 rounded-xl text-xs">
            {(
              [
                { id: "all", label: `Todos (${deliveryLogs.length})` },
                {
                  id: "sent",
                  label: `Exitosos (${deliveryLogs.filter((l) => l.status === "sent").length})`,
                },
                {
                  id: "failed",
                  label: `Fallidos (${deliveryLogs.filter((l) => l.status === "failed").length})`,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLogStatusFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                  logStatusFilter === opt.id
                    ? "bg-bg-card text-text-main shadow-xs"
                    : "text-text-dim hover:text-text-main"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {isLoadingLogs ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="animate-spin text-accent-green" size={24} />
          </div>
        ) : filteredLogs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className={TABLE_HEAD_CELL}>Cuándo</th>
                  <th className={TABLE_HEAD_CELL}>Canal</th>
                  <th className={TABLE_HEAD_CELL}>Notificación</th>
                  <th className={TABLE_HEAD_CELL}>Estado</th>
                  <th className={TABLE_HEAD_CELL}>HTTP / Latencia</th>
                  <th className={TABLE_HEAD_CELL}>Detalle</th>
                  <th className={`${TABLE_HEAD_CELL} text-right`}>Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-base/30 text-xs">
                {filteredLogs.slice(0, 20).map((log) => {
                  const isRetrying = retryingLogId === log.id;
                  return (
                    <tr key={log.id} className="hover:bg-bg-card-hover/40 transition-colors">
                      <td className="px-3 py-2.5 font-mono text-text-dim whitespace-nowrap">
                        <RelativeTime value={log.created_at} />
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-text-main whitespace-nowrap">
                        {log.channel_name || "Canal eliminado"}
                      </td>
                      <td className="px-3 py-2.5 text-text-main truncate max-w-[240px]">
                        {log.title}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <StatusPill
                          size="xs"
                          label={
                            log.status === "sent"
                              ? "Enviado"
                              : log.status === "failed"
                              ? "Fallido"
                              : "Pendiente"
                          }
                          tone={
                            log.status === "sent"
                              ? "success"
                              : log.status === "failed"
                              ? "danger"
                              : "warning"
                          }
                          shape={
                            log.status === "sent"
                              ? "check"
                              : log.status === "failed"
                              ? "error"
                              : "clock"
                          }
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-text-muted whitespace-nowrap">
                        {log.http_status ? `HTTP ${log.http_status}` : "—"} ·{" "}
                        {log.duration_ms || 0}ms
                      </td>
                      <td className="px-3 py-2.5 truncate max-w-[260px]">
                        {log.error_message ? (
                          <span className="text-rose-400">{log.error_message}</span>
                        ) : (
                          <span className="text-text-dim">
                            {log.response || "Despachado correctamente"}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {log.status === "failed" && (
                          <AdminButton
                            capability="notifications.retry"
                            type="button"
                            onClick={() => void handleRetryNotification(log.id)}
                            disabled={isRetrying}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/10 hover:bg-amber-500 hover:text-black text-amber-300 border border-amber-500/30 rounded-lg text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {isRetrying ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <RotateCcw size={11} />
                            )}
                            Reintentar
                          </AdminButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-text-dim text-xs py-8 text-center">
            No hay registros de envío para el filtro seleccionado.
          </p>
        )}
      </div>

      {showForm && (
        <ChannelForm
          channel={editingChannel}
          onSubmit={async (data) => {
            await saveMutation.mutateAsync(data);
          }}
          onClose={() => {
            setShowForm(false);
            setEditingChannel(null);
          }}
        />
      )}

      <ChannelDetailDrawer
        channel={inspectingChannel}
        isOpen={!!inspectingChannel}
        onClose={() => setInspectingChannel(null)}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => hasPrev && setInspectingChannel(filteredChannels[inspectingIndex - 1])}
        onNext={() => hasNext && setInspectingChannel(filteredChannels[inspectingIndex + 1])}
        onOpenEdit={(c) => {
          setInspectingChannel(null);
          setEditingChannel(c);
          setShowForm(true);
        }}
        onTestChannel={handleTestChannel}
        channelLogs={deliveryLogs}
        isLoadingLogs={isLoadingLogs}
        onRetryNotification={handleRetryNotification}
        retryingId={retryingLogId}
      />

      <ConfirmDelete
        isOpen={!!deleteChannel}
        itemName={deleteChannel?.name || "este canal"}
        isDeleting={deleteMutation.isPending}
        onConfirm={() => deleteChannel && deleteMutation.mutate(deleteChannel.id)}
        onClose={() => setDeleteChannel(null)}
      />

      <ConfirmDelete
        isOpen={confirmBulkDelete}
        itemName={`${selectedIds.length} canales seleccionados`}
        isDeleting={false}
        onConfirm={() => void handleBulkAction("delete")}
        onClose={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
