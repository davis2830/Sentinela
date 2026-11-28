import { Link } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import type { DashboardPayload, DashboardRange } from "../../types/dashboard";

const RANGES: { id: DashboardRange; label: string }[] = [
  { id: "1h", label: "1 h" },
  { id: "6h", label: "6 h" },
  { id: "24h", label: "24 h" },
  { id: "7d", label: "7 d" },
];

export function formatRelativeSince(epochMs: number | null | undefined): string {
  if (!epochMs) return "";
  const sec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
  if (sec < 60) return `${Math.max(1, sec)} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 48) return `${hrs} h`;
  return `${Math.floor(hrs / 24)} d`;
}

interface DashboardHeaderProps {
  data: DashboardPayload;
  range: DashboardRange;
  onRangeChange: (next: DashboardRange) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  isStaleError: boolean;
  staleSinceMs: number | null;
}

export default function DashboardHeader({
  data,
  range,
  onRangeChange,
  onRefresh,
  isRefreshing,
  isStaleError,
  staleSinceMs,
}: DashboardHeaderProps) {
  const { status, kpis, context } = data;

  const renderStatusPill = () => {
    if (status === "stopped") {
      const ago = formatRelativeSince(context.scheduler_stopped_since);
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400">
          <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          <span>
            Monitoreo detenido{ago ? ` · sin datos desde hace ${ago}` : ""}
          </span>
        </span>
      );
    }
    if (status === "attention") {
      const parts = [
        kpis.down > 0
          ? `${kpis.down} ${kpis.down === 1 ? "caído" : "caídos"}`
          : null,
        kpis.degraded > 0
          ? `${kpis.degraded} ${kpis.degraded === 1 ? "degradado" : "degradados"}`
          : null,
      ].filter(Boolean);
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400">
          <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0" />
          <span>Atención requerida · {parts.join(" · ")}</span>
        </span>
      );
    }
    if (status === "degraded") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
          <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
          <span>
            Degradado · {kpis.degraded}{" "}
            {kpis.degraded === 1 ? "recurso" : "recursos"}
          </span>
        </span>
      );
    }
    if (status === "empty") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-text-dim">
          <span className="h-2 w-2 rounded-full bg-slate-500 shrink-0" />
          <span>Sin recursos monitoreados aún</span>
        </span>
      );
    }
    const lastAgo = formatRelativeSince(context.last_check_at);
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400/90">
        <CheckCircle2 size={14} className="shrink-0" />
        <span>
          Todo operativo · {kpis.total}{" "}
          {kpis.total === 1 ? "recurso" : "recursos"}
          {lastAgo ? ` · último chequeo hace ${lastAgo}` : ""}
        </span>
      </span>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Main Header Row */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <h1 className="text-xl font-bold text-text-main tracking-tight font-sans">
            Panel principal
          </h1>
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-4 w-px bg-border-base"
          />
          {renderStatusPill()}
          {isStaleError && staleSinceMs && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-500/35 text-[11px] text-amber-300 font-mono">
              Datos de hace {formatRelativeSince(staleSinceMs)} · reintentando
            </span>
          )}
        </div>

        {/* Right: Range selector (1h · 6h · 24h · 7d) + Refresh button */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Rango de tiempo"
            className="inline-flex items-center rounded-xl border border-border-base bg-bg-card p-0.5"
          >
            {RANGES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onRangeChange(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono transition-colors cursor-pointer !min-h-0 ${
                  range === opt.id
                    ? "bg-accent-green/20 text-accent-green font-semibold"
                    : "text-text-dim hover:text-text-main"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Actualizar panel principal"
            aria-label="Actualizar panel principal"
            className="h-8 w-8 grid place-items-center rounded-xl border border-border-base bg-bg-card text-text-muted hover:text-accent-green hover:border-accent-green/50 disabled:opacity-50 transition-colors cursor-pointer !min-h-0 !min-w-0"
          >
            <RefreshCw
              size={14}
              className={isRefreshing ? "animate-spin text-accent-green" : ""}
            />
          </button>
        </div>
      </div>

      {/* Global one-line banners (max 2: scheduler stopped + no destinations) */}
      {context.scheduler_state !== "ok" && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="inline-flex items-center gap-2 text-rose-200 font-medium">
            <AlertOctagon size={14} className="text-rose-400 shrink-0" />
            <span>
              El monitoreo no se ejecuta
              {context.scheduler_stopped_since
                ? ` desde hace ${formatRelativeSince(context.scheduler_stopped_since)}`
                : ""}
              {context.scheduler_reason ? ` · ${context.scheduler_reason}` : ""}
            </span>
          </span>
        </div>
      )}

      {!context.has_destinations && (
        <div className="rounded-xl border border-amber-500/35 px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="inline-flex items-center gap-2 text-amber-300/90 font-medium">
            <AlertTriangle size={14} className="text-amber-400 shrink-0" />
            <span>
              {kpis.pending_with_incident > 0
                ? `Hay ${kpis.pending_with_incident} ${kpis.pending_with_incident === 1 ? "incidente abierto" : "incidentes abiertos"} y nadie será notificado`
                : kpis.down > 0 || kpis.degraded > 0
                  ? "Hay problemas activos y nadie será notificado"
                  : "Sin destinos de notificación"}
            </span>
          </span>
          <Link
            to="/notifications"
            className="inline-flex items-center gap-1 text-accent-green hover:underline font-semibold whitespace-nowrap"
          >
            <span>Agregar destino</span>
            <ArrowRight size={12} />
          </Link>
        </div>
      )}
    </div>
  );
}
