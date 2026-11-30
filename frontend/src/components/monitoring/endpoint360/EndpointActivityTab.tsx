import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  History,
  Settings,
  XCircle,
} from "lucide-react";
import RelativeTime from "../../common/connectivity/RelativeTime";
import type { ActivityTimelineItem, EndpointOverviewPayload } from "../../../types/endpointOverview";

function formatUtcTimestamp(epochMs: number | string | null): string {
  if (epochMs == null) return "—";
  const ms = typeof epochMs === "number" ? epochMs : Date.parse(epochMs);
  if (!Number.isFinite(ms)) return "—";
  return `${new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(ms))} UTC`;
}

function EventIcon({ to }: { to: string }) {
  if (to === "down") return <XCircle size={15} className="text-rose-400 shrink-0" aria-hidden="true" />;
  if (to === "degraded") return <AlertTriangle size={15} className="text-amber-400 shrink-0" aria-hidden="true" />;
  if (to === "recovered" || to === "healthy") {
    return <CheckCircle2 size={15} className="text-emerald-400 shrink-0" aria-hidden="true" />;
  }
  return <History size={15} className="text-text-muted shrink-0" aria-hidden="true" />;
}

/** Single chronological timeline fusing outages, humanized alerts/incidents and collapsed config audit changes. */
export default function EndpointActivityTab({
  activity,
}: {
  activity: EndpointOverviewPayload["activity"];
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);

  const { timeline, config_changes } = activity;

  return (
    <div className="space-y-4">
      <section
        aria-label="Historial de actividad del sitio"
        className="rounded-xl border border-border-base bg-bg-card overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-border-base/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-text-main">Bitácora de actividad</h2>
          <span className="text-[11px] text-text-dim">{timeline.length} eventos en el rango</span>
        </div>

        {timeline.length === 0 ? (
          <p className="px-4 py-6 text-xs text-text-dim">
            No se registraron caídas, alertas ni cambios relevantes en este rango temporal.
          </p>
        ) : (
          <div>
            {timeline.map((item: ActivityTimelineItem) => {
              const isOpen = expandedId === item.id;
              const atIso = new Date(item.at).toISOString();
              const hasExtra = Boolean(item.detail || item.secondary || item.href);

              return (
                <div key={item.id} className="border-b border-border-base/70 last:border-b-0">
                  <div className="flex items-center gap-3 min-h-[48px] px-4 py-2 hover:bg-bg-card-hover/60 transition-colors">
                    <button
                      type="button"
                      onClick={() => hasExtra && setExpandedId(isOpen ? null : item.id)}
                      aria-expanded={hasExtra ? isOpen : undefined}
                      className={`flex-1 min-w-0 flex items-center gap-2.5 text-left !min-h-0 ${
                        hasExtra ? "cursor-pointer" : "cursor-default"
                      }`}
                    >
                      <EventIcon to={item.to} />
                      <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-text-main truncate">
                          {item.title}
                        </span>
                        <span className="rounded border border-border-base bg-bg-dark/60 px-1.5 py-0.5 text-[10px] font-medium text-text-muted shrink-0">
                          {item.module_label}
                        </span>
                        {item.badge && (
                          <span className="rounded border border-amber-500/30 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-text-dim shrink-0">
                        <RelativeTime value={atIso} />
                      </span>
                      {hasExtra &&
                        (isOpen ? (
                          <ChevronDown size={14} className="text-text-dim shrink-0" />
                        ) : (
                          <ChevronRight size={14} className="text-text-dim shrink-0" />
                        ))}
                    </button>
                  </div>

                  {isOpen && hasExtra && (
                    <div className="px-4 py-3 bg-bg-dark/45 border-t border-border-base/40 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-text-dim">
                        <span>{formatUtcTimestamp(item.at)}</span>
                        {item.href && (
                          <Link
                            to={item.href}
                            className="inline-flex items-center gap-1 text-text-main hover:underline"
                          >
                            <span>Abrir detalle</span>
                            <ArrowUpRight size={12} />
                          </Link>
                        )}
                      </div>
                      {item.secondary && <p className="text-text-muted">{item.secondary}</p>}
                      {item.detail && <p className="text-text-dim break-words">{item.detail}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {config_changes.length > 0 && (
        <section
          aria-label="Cambios de configuración"
          className="rounded-xl border border-border-base bg-bg-card overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            aria-expanded={configOpen}
            className="w-full min-h-[48px] px-4 py-2 flex items-center justify-between gap-3 text-left hover:bg-bg-card-hover/60 transition-colors cursor-pointer !min-h-[48px]"
          >
            <span className="flex items-center gap-2.5 text-xs font-medium text-text-main">
              <Settings size={14} className="text-text-muted shrink-0" />
              <span>{config_changes.length} cambios de configuración</span>
            </span>
            {configOpen ? (
              <ChevronDown size={14} className="text-text-dim" />
            ) : (
              <ChevronRight size={14} className="text-text-dim" />
            )}
          </button>

          {configOpen && (
            <ul className="border-t border-border-base/70 divide-y divide-border-base/50 bg-bg-dark/40">
              {config_changes.map((chg) => (
                <li
                  key={chg.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-text-muted">{chg.description}</span>
                  <span className="text-[11px] font-mono text-text-dim shrink-0">
                    {formatUtcTimestamp(chg.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
