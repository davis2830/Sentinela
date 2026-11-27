import AdminButton from "../common/AdminButton";
import React, { useState } from "react";
import {
  Calendar,
  Clock,
  Wrench,
  Play,
  CheckCircle2,
  XCircle,
  BellOff,
  Shield,
  Layers,
  Repeat,
  Send,
  Trash2,
  Edit,
  Globe,
  Zap,
  Plug,
  Lock,
  Users,
  ExternalLink,
} from "lucide-react";
import {
  RelativeTime,
  ResourceDetailDrawer,
  type StatusIconShape,
  type StatusTone,
} from "../common/module";
import type { MaintenanceWindow } from "../../types";

interface MaintenanceDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  window: MaintenanceWindow | null;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onStart: (id: string) => void;
  onComplete: (id: string) => void;
  onCancel: (id: string) => void;
  onEdit: (window: MaintenanceWindow) => void;
  onRequestDelete: (window: MaintenanceWindow) => void;
  onAddUpdate: (id: string, message: string, status?: string) => Promise<void>;
  isStarting?: boolean;
  isCompleting?: boolean;
  isCancelling?: boolean;
}

const RECURRENCE_LABELS: Record<string, string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
};

function getMaintenanceStatus(item: MaintenanceWindow): {
  label: string;
  tone: StatusTone;
  shape: StatusIconShape;
} {
  const isLive = item.status === "in_progress" || item.is_active_now;
  if (isLive) return { label: "En curso", tone: "warning", shape: "clock" };
  if (item.status === "completed") return { label: "Completado", tone: "success", shape: "check" };
  if (item.status === "cancelled") return { label: "Cancelado", tone: "danger", shape: "revoked" };
  return { label: "Programado", tone: "neutral", shape: "clock" };
}

export const MaintenanceDetailDrawer: React.FC<MaintenanceDetailDrawerProps> = ({
  isOpen,
  onClose,
  window: item,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onStart,
  onComplete,
  onCancel,
  onEdit,
  onRequestDelete,
  onAddUpdate,
  isStarting,
  isCompleting,
  isCancelling,
}) => {
  const [activeTab, setActiveTab] = useState<"overview" | "timeline" | "actions">("overview");
  const [updateMsg, setUpdateMsg] = useState("");
  const [updateStatus, setUpdateStatus] = useState("");
  const [isPostingUpdate, setIsPostingUpdate] = useState(false);

  if (!isOpen || !item) return null;

  const startDate = new Date(item.start_time);
  const endDate = new Date(item.end_time);

  const tabs: { id: "overview" | "timeline" | "actions"; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Detalles & Targets", icon: <Layers size={13} /> },
    { id: "timeline", label: `Bitácora (${item.updates?.length || 0})`, icon: <Clock size={13} /> },
    { id: "actions", label: "Controles", icon: <Wrench size={13} /> },
  ];

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateMsg.trim()) return;
    try {
      setIsPostingUpdate(true);
      await onAddUpdate(item.id, updateMsg.trim(), updateStatus || undefined);
      setUpdateMsg("");
      setUpdateStatus("");
    } finally {
      setIsPostingUpdate(false);
    }
  };

  const getTargetIcon = (type: string) => {
    switch (type) {
      case "all":
        return <Globe size={13} className="text-accent-green" />;
      case "monitoring":
        return <Zap size={13} className="text-accent-blue" />;
      case "ssl":
        return <Lock size={13} className="text-accent-yellow" />;
      case "api_check":
        return <Plug size={13} className="text-accent-purple" />;
      default:
        return <Layers size={13} className="text-text-muted" />;
    }
  };

  return (
    <ResourceDetailDrawer
      focusKey={item.id}
      ariaLabel={`Ventana de mantenimiento ${item.title}`}
      title={item.title}
      status={getMaintenanceStatus(item)}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Ventana anterior"
      nextLabel="Siguiente ventana"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <div className="text-xs text-text-dim font-mono">
            ID {item.id.slice(0, 8)} · Creada por {item.created_by_name || "Sistema"}
          </div>
          <div className="flex items-center gap-1 border-t border-border-base/60 pt-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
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
          <div className="flex items-center gap-2">
            {item.status === "scheduled" && (
              <AdminButton
                capability="maintenance.start"
                type="button"
                disabled={isStarting}
                onClick={() => onStart(item.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 hover:bg-sky-500/25 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Play size={13} />
                <span>Iniciar</span>
              </AdminButton>
            )}
            {item.status === "in_progress" && (
              <AdminButton
                capability="maintenance.complete"
                type="button"
                disabled={isCompleting}
                onClick={() => onComplete(item.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 size={13} />
                <span>Completar</span>
              </AdminButton>
            )}
            <AdminButton
              capability="maintenance.update"
              type="button"
              onClick={() => {
                onClose();
                onEdit(item);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-main hover:border-border-accent text-xs font-medium cursor-pointer"
            >
              <Edit size={13} />
              <span>Editar</span>
            </AdminButton>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-text-main text-xs font-medium cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      {activeTab === "overview" && (
        <div className="space-y-5 text-xs">
          <div>
            <h4 className="text-[11px] font-mono uppercase tracking-wider text-text-dim mb-1.5">
              Descripción operativa
            </h4>
            <p className="text-xs text-text-muted leading-relaxed p-3 bg-bg-dark border border-border-base rounded-xl">
              {item.description || "Sin descripción adicional para esta ventana."}
            </p>
          </div>

          <div className="p-4 bg-bg-dark border border-border-base rounded-2xl space-y-3">
            <h4 className="text-[11px] font-mono uppercase tracking-wider text-text-dim flex items-center justify-between">
              <span>Programación temporal</span>
              <span className="text-accent-green font-bold">
                {item.duration_minutes > 60
                  ? `${Math.floor(item.duration_minutes / 60)}h ${item.duration_minutes % 60}m`
                  : `${item.duration_minutes}m`}
              </span>
            </h4>

            <div className="grid grid-cols-2 gap-3 font-mono">
              <div className="p-2.5 bg-bg-card border border-border-base/70 rounded-xl">
                <div className="text-[11px] text-text-dim flex items-center gap-1 mb-1">
                  <Calendar size={11} className="text-accent-blue" /> Inicio
                </div>
                <div className="text-text-main font-semibold">
                  {startDate.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}
                </div>
              </div>
              <div className="p-2.5 bg-bg-card border border-border-base/70 rounded-xl">
                <div className="text-[11px] text-text-dim flex items-center gap-1 mb-1">
                  <Clock size={11} className="text-accent-yellow" /> Fin
                </div>
                <div className="text-text-main font-semibold">
                  {endDate.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}
                </div>
              </div>
            </div>

            {item.recurrence && item.recurrence !== "none" && (
              <div className="p-2.5 bg-sky-500/10 border border-sky-500/30 rounded-xl text-xs text-sky-300 flex items-center gap-2">
                <Repeat size={13} />
                <span>
                  Recurrencia:{" "}
                  <strong>{RECURRENCE_LABELS[item.recurrence] || item.recurrence}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                item.suppress_notifications
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                  : "bg-bg-dark border-border-base text-text-dim opacity-60"
              }`}
            >
              <BellOff size={16} />
              <div>
                <div className="font-semibold">Alertas silenciadas</div>
                <div className="text-[11px]">
                  {item.suppress_notifications ? "Activado" : "Desactivado"}
                </div>
              </div>
            </div>
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                item.exclude_from_sla
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                  : "bg-bg-dark border-border-base text-text-dim opacity-60"
              }`}
            >
              <Shield size={16} />
              <div>
                <div className="font-semibold">Excluido de SLA</div>
                <div className="text-[11px]">
                  {item.exclude_from_sla ? "Activado" : "Desactivado"}
                </div>
              </div>
            </div>
          </div>

          {item.publish_to_status_page && (
            <div className="p-3.5 bg-sky-500/10 border border-sky-500/30 rounded-xl flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Globe size={16} className="text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-text-main">Publicado en Status Page</div>
                  <div className="text-[11px] text-text-dim truncate">
                    {item.status_page_name || "Portal principal"}
                  </div>
                </div>
              </div>
              <a
                href={`/status/${item.status_page_slug || "global"}`}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-lg bg-bg-dark border border-border-base text-sky-400 hover:text-white text-xs font-medium inline-flex items-center gap-1 shrink-0"
              >
                <span>Ver</span>
                <ExternalLink size={11} />
              </a>
            </div>
          )}

          {item.responsible_team_name && (
            <div className="p-3 bg-bg-dark border border-border-base rounded-xl flex items-center justify-between">
              <span className="text-text-dim flex items-center gap-1.5">
                <Users size={13} className="text-accent-blue" /> Cuadrilla responsable
              </span>
              <span className="font-semibold text-text-main flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: item.responsible_team_color || "#3B82F6" }}
                />
                {item.responsible_team_name}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-[11px] font-mono uppercase tracking-wider text-text-dim flex items-center justify-between">
              <span>Targets protegidos</span>
              <span className="text-accent-blue font-bold">{item.targets?.length || 0}</span>
            </h4>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {item.targets?.map((t, idx) => (
                <div
                  key={`${t.target_type}-${t.target_id || idx}`}
                  className="p-2.5 bg-bg-dark border border-border-base rounded-xl flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {getTargetIcon(t.target_type)}
                    <span className="font-medium text-text-main font-mono truncate">
                      {t.target_type === "all"
                        ? "Toda la organización (Global)"
                        : t.target_name || t.target_id}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-bg-card border border-border-base text-text-dim uppercase shrink-0">
                    {t.target_type}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="space-y-5 text-xs">
          <form
            onSubmit={handlePostUpdate}
            className="p-4 bg-bg-dark border border-border-base rounded-2xl space-y-3"
          >
            <div className="font-semibold text-text-main flex items-center gap-1.5">
              <Clock size={13} className="text-accent-green" /> Publicar avance en bitácora
            </div>
            <textarea
              rows={2}
              required
              value={updateMsg}
              onChange={(e) => setUpdateMsg(e.target.value)}
              placeholder="Ej. Servicios reiniciados y bajo verificación..."
              className="w-full bg-bg-card border border-border-base rounded-xl px-3 py-2 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green"
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={updateStatus}
                onChange={(e) => setUpdateStatus(e.target.value)}
                className="bg-bg-card border border-border-base rounded-xl px-2.5 py-1.5 text-xs text-text-main font-mono focus:outline-none focus:border-accent-green"
              >
                <option value="">Mantener estado ({item.status})</option>
                <option value="in_progress">En curso</option>
                <option value="completed">Completado</option>
              </select>
              <AdminButton
                capability="maintenance.update"
                type="submit"
                disabled={isPostingUpdate || !updateMsg.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-accent-green text-black font-semibold text-xs hover:bg-accent-green/90 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send size={12} /> Publicar
              </AdminButton>
            </div>
          </form>

          <div className="space-y-3 relative pl-4 before:content-[''] before:absolute before:left-1 before:top-2 before:bottom-2 before:w-0.5 before:bg-border-base">
            {item.updates && item.updates.length > 0 ? (
              item.updates.map((u) => (
                <div
                  key={u.id}
                  className="relative space-y-1 bg-bg-dark border border-border-base rounded-xl p-3"
                >
                  <div className="absolute -left-[19px] top-3.5 w-2.5 h-2.5 rounded-full bg-accent-blue border-2 border-bg-card" />
                  <div className="flex items-center justify-between text-[11px] text-text-dim font-mono">
                    <span className="font-semibold text-text-main">
                      {u.actor_name || "Operador"}
                    </span>
                    <RelativeTime value={u.posted_at} />
                  </div>
                  <p className="text-text-muted leading-relaxed">{u.message}</p>
                </div>
              ))
            ) : (
              <div className="text-center py-8 text-text-dim">
                No hay notas ni hitos registrados aún.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "actions" && (
        <div className="space-y-4 text-xs">
          <div className="p-4 bg-bg-dark border border-border-base rounded-2xl space-y-3">
            <h4 className="font-semibold text-text-main">Ciclo de vida</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <AdminButton
                capability="maintenance.start"
                type="button"
                disabled={isStarting || item.status === "in_progress" || item.status === "completed"}
                onClick={() => onStart(item.id)}
                className="py-2.5 px-4 rounded-xl font-semibold bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Play size={14} /> Iniciar ahora
              </AdminButton>
              <AdminButton
                capability="maintenance.complete"
                type="button"
                disabled={isCompleting || item.status === "completed"}
                onClick={() => onComplete(item.id)}
                className="py-2.5 px-4 rounded-xl font-semibold bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <CheckCircle2 size={14} /> Marcar completado
              </AdminButton>
            </div>
            {item.status !== "cancelled" && item.status !== "completed" && (
              <AdminButton
                capability="maintenance.cancel"
                type="button"
                disabled={isCancelling}
                onClick={() => onCancel(item.id)}
                className="w-full py-2 px-4 rounded-xl font-medium bg-bg-card border border-border-base text-text-muted hover:text-rose-400 hover:border-rose-500/40 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <XCircle size={14} /> Cancelar ventana
              </AdminButton>
            )}
          </div>

          <div className="p-4 bg-bg-dark border border-border-base rounded-2xl space-y-3">
            <h4 className="font-semibold text-text-main">Administración</h4>
            <div className="flex items-center gap-2">
              <AdminButton
                capability="maintenance.update"
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(item);
                }}
                className="flex-1 py-2 px-4 rounded-xl font-medium bg-bg-card border border-border-base text-text-main hover:bg-bg-card-hover inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Edit size={13} /> Editar ventana
              </AdminButton>
              <AdminButton
                capability="maintenance.delete"
                type="button"
                onClick={() => onRequestDelete(item)}
                className="py-2 px-4 rounded-xl font-medium bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 size={13} /> Eliminar
              </AdminButton>
            </div>
          </div>
        </div>
      )}
    </ResourceDetailDrawer>
  );
};
