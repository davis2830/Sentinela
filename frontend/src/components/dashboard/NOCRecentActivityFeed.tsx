import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileClock,
  XCircle,
} from "lucide-react";
import type { DashboardActivityEvent } from "../../utils/dashboardModel";

interface Props {
  events: DashboardActivityEvent[];
  loading: boolean;
  partialError: boolean;
  onNavigate: (path: string) => void;
}

type Filter = "changes" | "all" | "operations";

function relativeTimeLower(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "recién";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

function eventIconAndTone(event: DashboardActivityEvent) {
  if (event.type === "audit") {
    return {
      Icon: FileClock,
      color: event.severity === "warning" ? "text-amber-400" : "text-sky-400",
    };
  }
  if (event.severity === "critical") {
    return { Icon: XCircle, color: "text-rose-400" };
  }
  if (event.severity === "warning") {
    return { Icon: AlertTriangle, color: "text-amber-400" };
  }
  if (event.severity === "unknown") {
    return { Icon: Clock3, color: "text-slate-400" };
  }
  return { Icon: CheckCircle2, color: "text-emerald-400" };
}

function NOCRecentActivityFeed({
  events,
  loading,
  partialError,
  onNavigate,
}: Props) {
  // Default to "changes" (real transitions, incidents, renewals, DNS/domain/audit changes)
  const [filter, setFilter] = useState<Filter>("changes");
  const [showGroupedHealthy, setShowGroupedHealthy] = useState(false);

  const { primaryEvents, healthyOps } = useMemo(() => {
    const scoped =
      filter === "all"
        ? events
        : events.filter((event) => event.category === filter);

    if (filter === "changes") {
      return { primaryEvents: scoped.slice(0, 12), healthyOps: [] as DashboardActivityEvent[] };
    }

    // Group repetitive healthy operation checks so they don't flood the feed
    const nonHealthy: DashboardActivityEvent[] = [];
    const healthy: DashboardActivityEvent[] = [];
    for (const ev of scoped) {
      if (ev.category === "operations" && ev.severity === "healthy") {
        healthy.push(ev);
      } else {
        nonHealthy.push(ev);
      }
    }
    return {
      primaryEvents: nonHealthy.slice(0, 10),
      healthyOps: healthy,
    };
  }, [events, filter]);

  const latestHealthyAt = healthyOps[0]?.occurredAt ?? null;

  return (
    <section
      className="bg-bg-card border border-border-base rounded-2xl p-4 sm:p-5 shadow-sm h-full flex flex-col"
      data-testid="dashboard-activity"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Activity size={15} className="text-sky-400 shrink-0" />
          <h3 className="text-sm font-semibold text-text-main">Actividad</h3>
        </div>

        <div className="flex gap-0.5 rounded-lg border border-border-base bg-bg-dark p-0.5">
          {(
            [
              ["changes", "Cambios"],
              ["all", "Todo"],
              ["operations", "Operación"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              data-testid={`dashboard-activity-${value}`}
              onClick={() => setFilter(value)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                filter === value
                  ? "bg-bg-card text-text-main shadow-sm"
                  : "text-text-dim hover:text-text-main"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {partialError && (
        <p className="mb-2 text-xs text-amber-300">
          Actividad parcial: uno o más orígenes no respondieron.
        </p>
      )}

      <div className="flex-1 divide-y divide-border-base/40">
        {loading ? (
          <div className="space-y-1.5">
            {[0, 1, 2, 3, 4].map((value) => (
              <div
                key={value}
                className="h-9 rounded-lg bg-bg-dark/60 animate-pulse"
              />
            ))}
          </div>
        ) : primaryEvents.length === 0 && healthyOps.length === 0 ? (
          <div className="py-10 text-center text-xs text-text-dim">
            <Clock3 size={22} className="mx-auto mb-2 opacity-60" />
            <p>
              {filter === "changes"
                ? "Sin cambios ni transiciones en este período."
                : "Sin actividad en este período."}
            </p>
          </div>
        ) : (
          <>
            {primaryEvents.map((event) => {
              const { Icon, color } = eventIconAndTone(event);
              return (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => onNavigate(event.path)}
                  title={`${event.title} — ${event.changeLabel} (${event.moduleLabel})`}
                  className="w-full flex items-center justify-between gap-2.5 py-2 px-1.5 rounded-lg text-left hover:bg-white/[0.03] transition-colors cursor-pointer !min-h-0"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Icon size={13} className={`${color} shrink-0`} />
                    <span className="text-xs font-medium text-text-main truncate max-w-[48%]">
                      {event.title}
                    </span>
                    <span className="text-xs text-text-muted truncate">
                      {event.changeLabel}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-text-dim shrink-0 tabular-nums">
                    {relativeTimeLower(event.occurredAt)}
                  </span>
                </button>
              );
            })}

            {healthyOps.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowGroupedHealthy((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 py-2 px-1.5 rounded-lg text-left hover:bg-white/[0.03] transition-colors cursor-pointer !min-h-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2
                      size={13}
                      className="text-emerald-400/80 shrink-0"
                    />
                    <span className="text-xs text-text-muted truncate">
                      Saludables ×{healthyOps.length}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-text-dim shrink-0 tabular-nums">
                    {latestHealthyAt ? relativeTimeLower(latestHealthyAt) : ""}
                  </span>
                </button>

                {showGroupedHealthy &&
                  healthyOps.slice(0, 12).map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      onClick={() => onNavigate(event.path)}
                      className="w-full flex items-center justify-between gap-2 py-1.5 pl-6 pr-1.5 rounded-lg text-left hover:bg-white/[0.03] transition-colors cursor-pointer !min-h-0"
                    >
                      <span className="text-[11px] text-text-muted truncate">
                        {event.title} · {event.moduleLabel}
                      </span>
                      <span className="font-mono text-[10px] text-text-dim shrink-0 tabular-nums">
                        {relativeTimeLower(event.occurredAt)}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-3 pt-2.5 border-t border-border-base/50 flex items-center justify-end">
        <button
          type="button"
          onClick={() => onNavigate("/audit-logs")}
          className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-accent-green transition-colors cursor-pointer !min-h-0"
        >
          <span>Ver historial</span>
          <ChevronRight size={13} />
        </button>
      </div>
    </section>
  );
}

export default React.memo(NOCRecentActivityFeed);
