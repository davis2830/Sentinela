import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  BellOff,
  Check,
  Copy,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type {
  EndpointOverviewPayload,
  EndpointRange,
} from "../../../types/endpointOverview";
import StatusPill from "../../shared/StatusPill";

const RANGES: Array<{ key: EndpointRange; label: string }> = [
  { key: "1h", label: "1 h" },
  { key: "6h", label: "6 h" },
  { key: "24h", label: "24 h" },
  { key: "7d", label: "7 d" },
];

function formatIntervalShort(seconds: number): string {
  if (seconds < 60) return `cada ${seconds} s`;
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return `cada ${hours} h`;
  }
  const mins = Math.round(seconds / 60);
  return `cada ${mins} min`;
}

/** Unified single-row endpoint header with range selector, primary scan trigger and overflow actions. */
export default function EndpointHeader({
  data,
  backTo: customBackTo,
  range,
  onRangeChange,
  onScanNow,
  scanning,
  onTogglePaused,
  togglingPause,
  onEdit,
  onOpenNotifications,
  onRequestDelete,
}: {
  data: EndpointOverviewPayload;
  backTo?: string;
  range: EndpointRange;
  onRangeChange: (r: EndpointRange) => void;
  onScanNow: () => void;
  scanning: boolean;
  onTogglePaused: () => Promise<void>;
  togglingPause: boolean;
  onEdit: () => void;
  onOpenNotifications: () => void;
  onRequestDelete: () => void;
}) {
  const { endpoint, state } = data;
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedHeartbeat, setCopiedHeartbeat] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen]);

  const backTo = customBackTo ?? (endpoint.target_type === "api" ? "/api-checks" : "/monitoring");
  const avail = endpoint.scan_availability;
  const scanBlocked = Boolean(avail && avail.status !== "ready");
  const scanBlockedReason = (() => {
    if (!avail || avail.status === "ready") return "";
    if (avail.status === "cooldown") {
      return `Espera ${avail.retry_after_seconds ?? 30} s para comprobar de nuevo`;
    }
    if (avail.status === "pending") return "Comprobación en curso";
    if (avail.status === "disabled") return "Sitio pausado";
    if (avail.status === "agent_managed") return "Gestionado por guardián Senti9";
    if (avail.status === "passive") return "Monitoreo pasivo · espera pulsos externos";
    if (avail.status === "read_only") return "Sin permisos para ejecutar comprobaciones";
    return "Requiere suscripción activa";
  })();
  const isHeartbeat = endpoint.target_type === "heartbeat";
  const handleCopyHeartbeat = async () => {
    if (!endpoint.heartbeat_url) return;
    await navigator.clipboard.writeText(endpoint.heartbeat_url);
    setCopiedHeartbeat(true);
    window.setTimeout(() => setCopiedHeartbeat(false), 2000);
  };
  const originLabel =
    endpoint.origin === "agent"
      ? `guardián ${endpoint.agent_probe_name || "Senti9"}`
      : "cloud";

  return (
    <header className="space-y-2">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Link
              to={backTo}
              className="inline-flex items-center gap-1 pr-1 text-xs font-medium text-text-muted hover:text-text-main transition-colors"
            >
              <ArrowLeft size={13} />
              <span>Sitios</span>
            </Link>
            <h1 className="text-xl sm:text-[1.75rem] font-semibold tracking-tight text-text-main break-words min-w-0">
              {endpoint.name}
            </h1>
            <span title={state.since ? new Date(state.since).toISOString() : undefined}><StatusPill
              state={data.verdict.level === "warning" ? "degraded" : data.verdict.level === "danger" ? "down" : state.value}
              label={data.verdict.level === "healthy" ? undefined : data.verdict.headline}
              className="max-w-full whitespace-normal"
            /></span>
          </div>

          {isHeartbeat ? (
            <p className="text-xs text-text-muted break-all">
              <span>Heartbeat pasivo</span>
              <span> · {formatIntervalShort(endpoint.interval_s)}</span>
              <span> · margen {endpoint.heartbeat_grace_seconds ?? 60} s</span>
              {endpoint.heartbeat_url && (
                <>
                  <span> · </span>
                  <span className="font-mono text-text-dim">{endpoint.heartbeat_url}</span>
                </>
              )}
            </p>
          ) : (
            <p className="text-xs text-text-muted break-all">
              <span className="font-mono text-text-dim">{endpoint.url}</span>
              <span> · {endpoint.method}</span>
              <span> · {formatIntervalShort(endpoint.interval_s)}</span>
              <span> · origen {originLabel}</span>
            </p>
          )}

          {endpoint.destinations_count === 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 pt-0.5">
              <BellOff size={13} className="shrink-0" aria-hidden="true" />
              <span>Nadie será notificado</span>
              <span className="text-text-dim">·</span>
              <button
                type="button"
                onClick={onOpenNotifications}
                className="font-medium underline underline-offset-2 hover:text-amber-200 cursor-pointer !min-h-0"
              >
                Agregar destino
              </button>
            </div>
          )}
        </div>

        <div className="flex min-w-0 max-w-full items-center gap-2 flex-wrap">
          <div
            role="group"
            aria-label="Rango de tiempo"
            className="inline-flex items-center rounded-lg border border-border-base bg-bg-card p-0.5"
          >
            {RANGES.map((item) => {
              const active = range === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onRangeChange(item.key)}
                  aria-pressed={active}
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer !min-h-0 ${
                    active
                      ? "border-emerald-500/45 bg-emerald-500/18 text-emerald-200 font-semibold"
                      : "border-transparent text-text-muted font-medium hover:text-text-main"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {isHeartbeat ? (
            <button
              type="button"
              onClick={handleCopyHeartbeat}
              disabled={!endpoint.heartbeat_url}
              title="Copiar URL pública para cronjobs y workers"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors disabled:opacity-50 cursor-pointer !min-h-0"
            >
              {copiedHeartbeat ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedHeartbeat ? "URL copiada" : "Copiar URL de pulso"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onScanNow}
              disabled={scanning || scanBlocked}
              title={scanBlocked ? scanBlockedReason : "Ejecutar comprobación inmediata"}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer !min-h-0"
            >
              {scanning ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              <span>{scanning ? "Comprobando…" : "Comprobar ahora"}</span>
            </button>
          )}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Más acciones"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-base bg-bg-card text-text-muted hover:text-text-main hover:border-border-subtle transition-colors cursor-pointer !min-h-0"
            >
              <MoreHorizontal size={16} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-48 rounded-lg border border-border-base bg-bg-card shadow-xl py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={togglingPause}
                  onClick={async () => {
                    setMenuOpen(false);
                    await onTogglePaused();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-text-main hover:bg-bg-card-hover disabled:opacity-50 cursor-pointer text-left !min-h-0"
                >
                  {endpoint.enabled ? <Pause size={13} /> : <Play size={13} />}
                  <span>
                    {endpoint.enabled ? "Pausar monitoreo" : "Reanudar monitoreo"}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-text-main hover:bg-bg-card-hover cursor-pointer text-left !min-h-0"
                >
                  <Pencil size={13} />
                  <span>Editar</span>
                </button>
                <div className="my-1 border-t border-border-base/70" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onRequestDelete();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer text-left !min-h-0"
                >
                  <Trash2 size={13} />
                  <span>Eliminar sitio</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
