import { apiFailure } from "../../services/errors";
import { useState } from "react";
import type {
  NotificationChannel,
  NotificationItem,
  ChannelType,
} from "../../types/notifications";
import AdminButton from "../common/AdminButton";
import { RelativeTime, ResourceDetailDrawer } from "../common/module";
import { api } from "../../services/api";
import {
  Send,
  MessageSquare,
  Bell,
  Radio,
  Mail,
  Webhook as WebhookIcon,
  ShieldAlert,
  Moon,
  Gauge,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  Play,
  Loader2,
  Copy,
  Check,
  Code2,
  Sparkles,
  Info,
  Calendar,
} from "lucide-react";

interface ChannelDetailDrawerProps {
  channel: NotificationChannel | null;
  isOpen: boolean;
  onClose: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onOpenEdit: (channel: NotificationChannel) => void;
  onTestChannel: (channel: NotificationChannel) => Promise<void>;
  channelLogs: NotificationItem[];
  isLoadingLogs: boolean;
  onRetryNotification: (notificationId: string) => Promise<void>;
  retryingId: string | null;
}

const TYPE_ICONS: Record<ChannelType, import("lucide-react").LucideIcon> = {
  telegram: Send,
  slack: MessageSquare,
  teams: Bell,
  discord: Radio,
  email: Mail,
  webhook: WebhookIcon,
};

export default function ChannelDetailDrawer({
  channel,
  isOpen,
  onClose,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onOpenEdit,
  onTestChannel,
  channelLogs,
  isLoadingLogs,
  onRetryNotification,
  retryingId,
}: ChannelDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "routing" | "simulator" | "logs">(
    "overview"
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testTitle, setTestTitle] = useState("[PRUEBA] Sentinel - Verificación de canal");
  const [testMessage, setTestMessage] = useState(
    "Mensaje de comprobación enviado desde Sentinel NOC."
  );
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<{
    success: boolean;
    status_code: number | null;
    duration_ms: number;
    message: string;
  } | null>(null);

  if (!isOpen || !channel) return null;

  const Icon = TYPE_ICONS[channel.channel_type] || WebhookIcon;
  const thisChannelLogs = channelLogs.filter((log) => log.channel === channel.id);
  const totalSent = thisChannelLogs.filter((l) => l.status === "sent").length;
  const totalFailed = thisChannelLogs.filter((l) => l.status === "failed").length;
  const totalDeliveries = totalSent + totalFailed;
  const successRate =
    totalDeliveries > 0 ? Math.round((totalSent / totalDeliveries) * 100) : null;
  const avgLatency =
    thisChannelLogs.length > 0
      ? Math.round(
          thisChannelLogs.reduce((acc, l) => acc + (l.duration_ms || 0), 0) /
            thisChannelLogs.length
        )
      : 0;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setSimulationResult(null);
    try {
      const response = await api.post("notifications/test-connection/", {
        channel_type: channel.channel_type,
        config: channel.config,
        custom_title: testTitle,
        custom_message: testMessage,
      });
      setSimulationResult(response.data?.data);
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      setSimulationResult({
        success: false,
        status_code: err?.response?.status || null,
        duration_ms: 0,
        message: err?.response?.data?.message || err.message || "Fallo de conexión.",
      });
    } finally {
      setIsSimulating(false);
    }
  };

  const sanitizeSecret = (val?: string) => {
    if (!val) return "No configurado";
    if (val.length <= 8) return "••••••••";
    return `${val.substring(0, 4)}••••••••${val.substring(val.length - 4)}`;
  };

  const tabs: {
    id: "overview" | "routing" | "simulator" | "logs";
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: "overview", label: "Resumen", icon: <Sparkles size={13} /> },
    { id: "routing", label: "Enrutamiento", icon: <ShieldAlert size={13} /> },
    { id: "simulator", label: "Probar", icon: <Play size={13} /> },
    { id: "logs", label: `Envíos (${thisChannelLogs.length})`, icon: <Clock size={13} /> },
  ];

  return (
    <ResourceDetailDrawer
      focusKey={channel.id}
      ariaLabel={`Detalle de canal ${channel.name}`}
      title={channel.name}
      titleBadge={
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-bg-dark border border-border-base text-[11px] font-mono text-text-muted capitalize">
          <Icon size={11} className="text-accent-green" />
          {channel.channel_type}
        </span>
      }
      status={
        channel.enabled
          ? { label: "Activo", tone: "success", shape: "check" }
          : { label: "Pausado", tone: "muted", shape: "pause" }
      }
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Canal anterior"
      nextLabel="Siguiente canal"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="bg-bg-dark border border-border-base/70 rounded-xl p-2">
              <div className="text-[11px] text-text-dim">Éxito</div>
              <div className="text-sm font-bold font-mono text-accent-green">
                {successRate != null ? `${successRate}%` : "—"}
              </div>
            </div>
            <div className="bg-bg-dark border border-border-base/70 rounded-xl p-2">
              <div className="text-[11px] text-text-dim">Enviados</div>
              <div className="text-sm font-bold font-mono text-text-main">{totalSent}</div>
            </div>
            <div className="bg-bg-dark border border-border-base/70 rounded-xl p-2">
              <div className="text-[11px] text-text-dim">Fallos</div>
              <div
                className={`text-sm font-bold font-mono ${
                  totalFailed > 0 ? "text-down" : "text-text-dim"
                }`}
              >
                {totalFailed}
              </div>
            </div>
            <div className="bg-bg-dark border border-border-base/70 rounded-xl p-2">
              <div className="text-[11px] text-text-dim">Latencia</div>
              <div className="text-sm font-bold font-mono text-accent">
                {avgLatency > 0 ? `${avgLatency}ms` : "—"}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 border-t border-border-base/60 pt-2 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-accent-green/15 text-accent-green border border-accent-green/30"
                    : "text-text-muted hover:text-text-main hover:bg-bg-dark border border-transparent"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <AdminButton
            capability="notifications.test"
            type="button"
            onClick={() => void onTestChannel(channel)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-accent-green/10 hover:bg-accent-green hover:text-accent-fg text-accent-green border border-accent-green/30 rounded-lg text-xs font-semibold transition-all cursor-pointer"
          >
            <Play size={12} />
            <span>Probar canal</span>
          </AdminButton>
          <div className="flex items-center gap-2">
            <AdminButton
              capability="notifications.update"
              type="button"
              onClick={() => {
                onClose();
                onOpenEdit(channel);
              }}
              className="px-3.5 py-1.5 bg-accent-green text-accent-fg font-semibold rounded-lg text-xs hover:opacity-90 cursor-pointer"
            >
              Editar
            </AdminButton>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-bg-dark border border-border-base rounded-lg text-xs text-text-muted hover:text-text-main cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      }
    >
      {activeTab === "overview" && (
        <div className="space-y-4 text-xs">
          <div className="bg-bg-dark border border-border-base rounded-2xl p-4">
            <h4 className="font-semibold text-text-muted mb-1 flex items-center gap-1.5">
              <Info size={13} className="text-accent-blue" />
              Descripción
            </h4>
            <p className="text-text-main">
              {channel.description || "Sin descripción registrada para este canal."}
            </p>
          </div>

          <div className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-border-base/50 pb-2">
              <h4 className="font-semibold text-text-main flex items-center gap-1.5">
                <Code2 size={13} className="text-accent-green" />
                Configuración
              </h4>
              <span className="font-mono text-[11px] text-text-dim">Credenciales sanitizadas</span>
            </div>

            {channel.channel_type === "telegram" && (
              <div className="space-y-2 font-mono">
                <div className="flex items-center justify-between bg-bg-card border border-border-base/50 rounded-xl p-2.5">
                  <div>
                    <span className="text-text-dim block text-[11px]">Chat ID</span>
                    <span className="text-text-main font-semibold">
                      {channel.config?.chat_id || "—"}
                    </span>
                  </div>
                  {channel.config?.chat_id && (
                    <button
                      type="button"
                      onClick={() => handleCopy(channel.config.chat_id || "", "chat_id")}
                      className="p-1.5 text-text-dim hover:text-text-main cursor-pointer"
                    >
                      {copiedKey === "chat_id" ? (
                        <Check size={13} className="text-accent-green" />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  )}
                </div>
                <div className="bg-bg-card border border-border-base/50 rounded-xl p-2.5">
                  <span className="text-text-dim block text-[11px]">Bot Token</span>
                  <span className="text-text-dim">
                    {sanitizeSecret(channel.config?.bot_token)}
                  </span>
                </div>
              </div>
            )}

            {["slack", "teams", "discord", "webhook"].includes(channel.channel_type) && (
              <div className="space-y-2 font-mono">
                <div className="flex items-start justify-between bg-bg-card border border-border-base/50 rounded-xl p-2.5 gap-2">
                  <div className="min-w-0">
                    <span className="text-text-dim block text-[11px]">Webhook URL</span>
                    <span className="text-text-main break-all">
                      {channel.config?.webhook_url || "—"}
                    </span>
                  </div>
                  {channel.config?.webhook_url && (
                    <button
                      type="button"
                      onClick={() => handleCopy(channel.config.webhook_url || "", "webhook_url")}
                      className="p-1.5 text-text-dim hover:text-text-main shrink-0 cursor-pointer"
                    >
                      {copiedKey === "webhook_url" ? (
                        <Check size={13} className="text-accent-green" />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  )}
                </div>
                {channel.config?.headers && Object.keys(channel.config.headers).length > 0 && (
                  <div className="bg-bg-card border border-border-base/50 rounded-xl p-2.5 space-y-1">
                    <span className="text-text-dim block text-[11px]">Encabezados custom</span>
                    {Object.entries(channel.config.headers).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between">
                        <span className="text-accent-blue">{k}:</span>
                        <span className="text-text-muted">{sanitizeSecret(String(v))}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {channel.channel_type === "email" && (
              <div className="space-y-2 font-mono">
                <div className="bg-bg-card border border-border-base/50 rounded-xl p-2.5">
                  <span className="text-text-dim block text-[11px]">Destinatarios</span>
                  <span className="text-text-main font-semibold">
                    {Array.isArray(channel.config?.recipients)
                      ? channel.config.recipients.join(", ")
                      : channel.config?.recipients || "—"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-bg-card border border-border-base/50 rounded-xl p-2.5">
                    <span className="text-text-dim block text-[11px]">Servidor SMTP</span>
                    <span className="text-text-main">
                      {channel.config?.smtp_host || "Predeterminado"}
                    </span>
                  </div>
                  <div className="bg-bg-card border border-border-base/50 rounded-xl p-2.5">
                    <span className="text-text-dim block text-[11px]">Puerto</span>
                    <span className="text-text-main">{channel.config?.smtp_port || 587}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-bg-dark/60 border border-border-base/50 rounded-xl p-3 flex items-center justify-between font-mono text-[11px] text-text-dim">
            <span className="flex items-center gap-1.5">
              <Calendar size={12} /> Creado <RelativeTime value={channel.created_at} />
            </span>
            <span>
              Actualizado <RelativeTime value={channel.updated_at} />
            </span>
          </div>
        </div>
      )}

      {activeTab === "routing" && (
        <div className="space-y-4 text-xs">
          <div className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-text-main flex items-center gap-1.5">
                <ShieldAlert size={13} className="text-down" />
                Severidad mínima
              </h4>
              <span className="px-2 py-0.5 rounded-full font-mono bg-accent/10 text-accent border border-accent/30">
                {channel.min_severity}
              </span>
            </div>
            <p className="text-text-muted">
              {channel.min_severity === "critical"
                ? "Solo despacha alertas de severidad Crítica."
                : channel.min_severity === "warning"
                ? "Despacha alertas Advertencia y Crítica."
                : "Despacha todas las severidades."}
            </p>
          </div>

          <div className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-text-main flex items-center gap-1.5">
                <Moon size={13} className="text-accent-purple" />
                Horario de silencio
              </h4>
              <span className="font-mono text-text-muted">
                {channel.quiet_hours_enabled
                  ? `${channel.quiet_hours_start} – ${channel.quiet_hours_end}`
                  : "Desactivado"}
              </span>
            </div>
            {channel.quiet_hours_enabled && (
              <p className="text-text-dim">
                Bypass crítico:{" "}
                {channel.quiet_hours_critical_override ? "Permitido" : "Bloqueado"}
              </p>
            )}
          </div>

          <div className="bg-bg-dark border border-border-base rounded-2xl p-4 flex items-center justify-between">
            <h4 className="font-semibold text-text-main flex items-center gap-1.5">
              <Gauge size={13} className="text-warn" />
              Límite por hora
            </h4>
            <span className="font-mono text-warn font-semibold">
              {channel.rate_limit_per_hour > 0
                ? `${channel.rate_limit_per_hour} / hora`
                : "Ilimitado"}
            </span>
          </div>
        </div>
      )}

      {activeTab === "simulator" && (
        <div className="space-y-4 text-xs">
          <div className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-3">
            <h4 className="font-semibold text-text-main flex items-center gap-1.5">
              <Play size={13} className="text-accent-green" />
              Prueba directa en vivo
            </h4>
            <div>
              <label className="block text-text-dim mb-1">Título</label>
              <input
                type="text"
                value={testTitle}
                onChange={(e) => setTestTitle(e.target.value)}
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 font-mono text-text-main focus:outline-none focus:border-accent-green"
              />
            </div>
            <div>
              <label className="block text-text-dim mb-1">Mensaje</label>
              <textarea
                rows={3}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 font-mono text-text-main focus:outline-none focus:border-accent-green"
              />
            </div>
            <div className="flex justify-end">
              <AdminButton
                capability="notifications.test"
                type="button"
                onClick={handleRunSimulation}
                disabled={isSimulating}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-accent-green text-accent-fg font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isSimulating ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                <span>{isSimulating ? "Enviando..." : "Ejecutar prueba"}</span>
              </AdminButton>
            </div>
          </div>

          {simulationResult && (
            <div
              className={`border rounded-2xl p-4 font-mono space-y-2 ${
                simulationResult.success
                  ? "bg-ok/10 border-ok/30 text-ok"
                  : "bg-down/10 border-down/30 text-down"
              }`}
            >
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  {simulationResult.success ? (
                    <CheckCircle2 size={15} />
                  ) : (
                    <XCircle size={15} />
                  )}
                  {simulationResult.success ? "Entrega exitosa" : "Fallo en entrega"}
                </span>
                <span>{simulationResult.duration_ms}ms</span>
              </div>
              <p className="text-text-main bg-bg-dark/60 p-2 rounded-lg break-words">
                {simulationResult.message}
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === "logs" && (
        <div className="space-y-3 text-xs">
          {isLoadingLogs ? (
            <div
              role="status"
              aria-label="Cargando envíos del canal..."
              className="space-y-2 animate-pulse"
            >
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="rounded-xl border border-border bg-surface-2/50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-3.5 w-32 rounded bg-surface-2" />
                    <div className="h-4 w-16 rounded-full bg-surface-2" />
                  </div>
                  <div className="h-3 w-3/4 rounded bg-surface-2/80" />
                </div>
              ))}
              <span className="sr-only">Cargando envíos del canal...</span>
            </div>
          ) : thisChannelLogs.length > 0 ? (
            thisChannelLogs.slice(0, 25).map((log) => {
              const isRetrying = retryingId === log.id;
              return (
                <div
                  key={log.id}
                  className="bg-bg-dark border border-border-base/70 rounded-xl p-3 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          log.status === "sent"
                            ? "bg-ok"
                            : log.status === "failed"
                            ? "bg-down"
                            : "bg-warn"
                        }`}
                      />
                      <span className="font-semibold text-text-main truncate">{log.title}</span>
                    </div>
                    <p className="text-text-dim line-clamp-1">
                      {log.error_message ? (
                        <span className="text-down">{log.error_message}</span>
                      ) : (
                        log.response || "Despachado"
                      )}
                    </p>
                    <div className="flex items-center gap-2.5 text-[11px] font-mono text-text-dim">
                      <RelativeTime value={log.created_at} />
                      {log.http_status && <span>HTTP {log.http_status}</span>}
                      {log.duration_ms > 0 && <span>{log.duration_ms}ms</span>}
                    </div>
                  </div>
                  {log.status === "failed" && (
                    <AdminButton
                      capability="notifications.retry"
                      type="button"
                      onClick={() => void onRetryNotification(log.id)}
                      disabled={isRetrying}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-warn/10 hover:bg-warn hover:text-accent-fg text-warn border border-warn/30 rounded-lg font-semibold shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      {isRetrying ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <RotateCcw size={11} />
                      )}
                      <span>Reintentar</span>
                    </AdminButton>
                  )}
                </div>
              );
            })
          ) : (
            <div className="text-center py-10 bg-bg-dark rounded-xl border border-border-base/50 text-text-muted">
              No hay envíos registrados para este canal.
            </div>
          )}
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
