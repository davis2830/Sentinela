import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Wrench,
  XCircle,
} from "lucide-react";
import type {
  DashboardChangeEvent,
  DashboardRange,
} from "../../types/dashboard";
import { formatRelativeSince } from "./DashboardHeader";

const RANGE_LABELS: Record<DashboardRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

const MODULE_LABELS: Record<string, string> = {
  uptime: "Uptime",
  api: "API",
  ssl: "SSL",
  dns: "DNS",
  domain: "Dominios",
  security: "Cabeceras",
  guardian: "Guardianes",
  incidents: "Incidentes",
  maintenance: "Mantenimiento",
  system: "Sistema",
  alerts: "Alertas",
};

function formatExactUtc(epochMs: number): string {
  const d = new Date(epochMs);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const datePart = d
    .toLocaleDateString("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    })
    .replace(/\.$/, "");
  return `${hh}:${mm} UTC · ${datePart}`;
}

interface DashboardRecentChangesProps {
  events: DashboardChangeEvent[];
  range: DashboardRange;
}

export default function DashboardRecentChanges({
  events,
  range,
}: DashboardRecentChangesProps) {
  const renderIcon = (toState: string) => {
    if (toState === "healthy") {
      return <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />;
    }
    if (toState === "degraded") {
      return <AlertTriangle size={13} className="text-amber-400 shrink-0" />;
    }
    if (toState === "down") {
      return <XCircle size={13} className="text-rose-400 shrink-0" />;
    }
    if (toState === "maintenance") {
      return <Wrench size={13} className="text-slate-400 shrink-0" />;
    }
    return <HelpCircle size={13} className="text-slate-400 shrink-0" />;
  };

  const visibleEvents = events.slice(0, 6);

  return (
    <section
      aria-label="Cambios recientes"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden flex flex-col"
    >
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold text-text-main">
            Cambios recientes
          </h2>
          <span className="font-mono text-[11px] text-text-dim">
            {RANGE_LABELS[range]}
          </span>
        </div>
        <Link
          to="/audit-logs"
          className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-accent-green transition-colors"
        >
          <span>Ver historial</span>
          <ArrowRight size={11} />
        </Link>
      </div>

      {visibleEvents.length === 0 ? (
        <div className="px-4 py-6 text-xs text-text-dim">
          Sin cambios de estado en el rango seleccionado ({RANGE_LABELS[range]})
        </div>
      ) : (
        <div className="divide-y divide-border-base/50">
          {visibleEvents.map((ev) => {
            const modLabel = MODULE_LABELS[ev.module] ?? ev.module;
            const fullTooltip = [
              `${ev.resource} · ${ev.label}`,
              ev.secondary ? ev.secondary : null,
              ev.detail ? ev.detail : null,
            ]
              .filter(Boolean)
              .join("\n");

            return (
              <Link
                key={ev.id}
                to={ev.link}
                title={fullTooltip}
                className="px-4 h-10 flex items-center justify-between gap-2.5 hover:bg-bg-card-hover/60 transition-colors text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {renderIcon(ev.to)}
                  <span className="font-sans font-semibold text-text-main truncate max-w-[145px] sm:max-w-[175px]">
                    {ev.resource}
                  </span>
                  <span className="text-[10px] px-1.5 py-px rounded border border-border-base/80 bg-bg-dark/80 text-text-dim shrink-0">
                    {modLabel}
                  </span>
                  {ev.badge && (
                    <span className="text-[10px] px-1.5 py-px rounded border border-amber-500/35 bg-amber-500/10 text-amber-300 shrink-0">
                      {ev.badge}
                    </span>
                  )}
                  <span className="text-text-muted truncate">
                    {ev.label}
                    {ev.secondary && (
                      <span className="text-text-dim"> · {ev.secondary}</span>
                    )}
                  </span>
                </div>

                <span
                  title={formatExactUtc(ev.at)}
                  className="font-mono text-[11px] text-text-dim whitespace-nowrap shrink-0 tabular-nums"
                >
                  hace {formatRelativeSince(ev.at)}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
