import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  XCircle,
} from "lucide-react";
import type { DashboardChangeEvent } from "../../types/dashboard";
import { formatRelativeSince } from "./DashboardHeader";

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
}

export default function DashboardRecentChanges({
  events,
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
    return <HelpCircle size={13} className="text-slate-400 shrink-0" />;
  };

  return (
    <section
      aria-label="Cambios recientes"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden flex flex-col"
    >
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-text-main">
          Cambios recientes
        </h2>
        <Link
          to="/audit-logs"
          className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-accent-green transition-colors"
        >
          <span>Ver historial</span>
          <ArrowRight size={11} />
        </Link>
      </div>

      {events.length === 0 ? (
        <div className="px-4 py-6 text-xs text-text-dim">
          Sin cambios de estado recientes
        </div>
      ) : (
        <div className="divide-y divide-border-base/50">
          {events.map((ev) => (
            <Link
              key={ev.id}
              to={ev.link}
              className="px-4 h-9 flex items-center justify-between gap-3 hover:bg-bg-card-hover/60 transition-colors text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {renderIcon(ev.to)}
                <span className="font-mono text-text-main truncate max-w-[160px] sm:max-w-[200px]">
                  {ev.resource}
                </span>
                <span
                  className="text-text-muted truncate"
                  title={ev.label}
                >
                  {ev.label}
                </span>
              </div>

              <span
                title={formatExactUtc(ev.at)}
                className="font-mono text-[11px] text-text-dim whitespace-nowrap shrink-0 tabular-nums"
              >
                hace {formatRelativeSince(ev.at)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
