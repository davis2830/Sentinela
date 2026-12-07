import { Clock, PauseCircle } from "lucide-react";
import type { Incident } from "../../types/incidents";
import IncidentSLABadge from "./IncidentSLABadge";
import {
  formatIncidentDuration,
  formatIncidentExactUtc,
  formatIncidentUtcDateTime,
  formatIncidentUtcTime,
} from "./incidentFormatters";

function alertTextToneClass(status?: string): string {
  // Color text ONLY when breached or at risk; met/on_track stay calm neutral
  switch (status) {
    case "breached":
      return "text-down font-semibold";
    case "at_risk":
      return "text-warn font-semibold";
    default:
      return "text-fg font-medium";
  }
}

function dotToneClass(status?: string): string {
  switch (status) {
    case "met":
      return "bg-ok";
    case "breached":
      return "bg-down";
    case "at_risk":
      return "bg-warn";
    default:
      return "bg-border-input";
  }
}

function SLAPlanVsRealTable({ incident }: { incident: Incident }) {
  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const sla = incident.sla_summary;
  const isImplicitResponse =
    Boolean(sla?.response.is_implicit) || (isTerminal && !incident.acknowledged_at);

  const rows: {
    id: string;
    label: string;
    dotCls: string;
    limitText: string;
    limitTitle?: string;
    actualText: string;
    actualSub?: string;
    actualTitle?: string;
    actualCls: string;
  }[] = [
    {
      id: "open",
      label: "Apertura",
      dotCls: "bg-fg",
      limitText: "—",
      actualText: formatIncidentUtcDateTime(incident.opened_at),
      actualTitle: formatIncidentExactUtc(incident.opened_at),
      actualCls: "text-fg font-medium",
    },
    {
      id: "response",
      label: "Respuesta",
      dotCls: dotToneClass(sla?.response.status),
      limitText: sla?.response.due_at ? formatIncidentUtcTime(sla.response.due_at) : "—",
      limitTitle: sla?.response.due_at ? formatIncidentExactUtc(sla.response.due_at) : undefined,
      actualText: isImplicitResponse
        ? "Implícita"
        : incident.acknowledged_at
          ? formatIncidentUtcTime(incident.acknowledged_at)
          : "Pendiente",
      actualSub:
        !isImplicitResponse && incident.acknowledged_at
          ? formatIncidentDuration(sla?.response.actual_minutes)
          : undefined,
      actualTitle: incident.acknowledged_at
        ? formatIncidentExactUtc(incident.acknowledged_at)
        : undefined,
      actualCls:
        isImplicitResponse || !incident.acknowledged_at
          ? "text-muted"
          : alertTextToneClass(sla?.response.status),
    },
    {
      id: "mitigated",
      label: "Mitigación",
      dotCls: incident.mitigated_at ? "bg-ok" : "bg-border-input",
      limitText: "—",
      actualText: incident.mitigated_at
        ? formatIncidentUtcTime(incident.mitigated_at)
        : "Sin registrar",
      actualTitle: incident.mitigated_at
        ? formatIncidentExactUtc(incident.mitigated_at)
        : undefined,
      actualCls: incident.mitigated_at ? "text-fg font-medium" : "text-muted",
    },
    {
      id: "resolution",
      label: "Resolución",
      dotCls: dotToneClass(sla?.resolution.status),
      limitText: sla?.resolution.due_at ? formatIncidentUtcTime(sla.resolution.due_at) : "—",
      limitTitle: sla?.resolution.due_at
        ? formatIncidentExactUtc(sla.resolution.due_at)
        : undefined,
      actualText:
        incident.resolved_at || incident.closed_at
          ? formatIncidentUtcTime(incident.resolved_at || incident.closed_at)
          : "En curso",
      actualSub:
        incident.resolved_at || incident.closed_at
          ? formatIncidentDuration(sla?.resolution.actual_minutes)
          : undefined,
      actualTitle:
        incident.resolved_at || incident.closed_at
          ? formatIncidentExactUtc(incident.resolved_at || incident.closed_at)
          : undefined,
      actualCls:
        incident.resolved_at || incident.closed_at
          ? alertTextToneClass(sla?.resolution.status)
          : sla?.resolution.status === "breached" || sla?.resolution.status === "at_risk"
            ? alertTextToneClass(sla?.resolution.status)
            : "text-muted",
    },
  ];

  return (
    <div className="space-y-1.5 font-sans tabular-nums">
      <div className="grid grid-cols-[minmax(0,1fr)_82px_96px] gap-2 px-1 text-[11px] font-medium text-muted">
        <span>Hito</span>
        <span className="text-right">Límite</span>
        <span className="text-right">Real</span>
      </div>

      <ol className="divide-y divide-border/50">
        {rows.map((row) => (
          <li
            key={row.id}
            className="grid grid-cols-[minmax(0,1fr)_82px_96px] gap-2 items-baseline py-2 px-1 text-[11px]"
          >
            <span className="inline-flex items-center gap-2 min-w-0 text-fg">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${row.dotCls}`}
                aria-hidden="true"
              />
              <span className="truncate text-muted font-medium">{row.label}</span>
            </span>

            <span
              className="text-right text-muted truncate"
              title={row.limitTitle}
            >
              {row.limitText}
            </span>

            <span
              className={`text-right truncate ${row.actualCls}`}
              title={row.actualTitle}
            >
              <span>{row.actualText}</span>
              {row.actualSub && (
                <span className="block text-[11px] text-muted font-normal">
                  {row.actualSub}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function IncidentSLATimelineCard({ incident }: { incident: Incident }) {
  const sla = incident.sla_summary;
  return (
    <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold text-fg flex items-center gap-1.5">
          <Clock size={14} className="text-muted" aria-hidden="true" />
          Plan vs real
        </h4>
        {sla?.paused_seconds ? (
          <span className="text-[11px] text-muted font-sans tabular-nums">
            Pausado: {formatIncidentDuration(sla.paused_seconds / 60)}
          </span>
        ) : null}
      </div>
      <SLAPlanVsRealTable incident={incident} />
    </div>
  );
}

export interface IncidentSLACardProps {
  incident: Incident;
  variant?: "compact" | "full";
}

export default function IncidentSLACard({
  incident,
  variant = "compact",
}: IncidentSLACardProps) {
  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const sla = incident.sla_summary;
  const isImplicitResponse =
    Boolean(sla?.response.is_implicit) || (isTerminal && !incident.acknowledged_at);

  const isFull = variant === "full";

  return (
    <section
      aria-label="Resumen de SLA"
      className={
        isFull
          ? "rounded-2xl border border-border bg-surface p-4 space-y-3 text-xs"
          : "rounded-xl border border-border bg-surface-2/40 px-2.5 py-2 space-y-1.5 font-sans tabular-nums"
      }
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <IncidentSLABadge sla={sla} compact={false} />
        <div className="flex items-center gap-1.5 text-[11px] text-muted font-sans tabular-nums flex-wrap">
          {incident.reopened_count ? (
            <span className="px-1.5 py-0.5 rounded bg-warn/15 text-warn border border-warn/30">
              Reabierto ×{incident.reopened_count}
            </span>
          ) : null}
          {incident.closed_by_system && (
            <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
              Cerrado por sistema
            </span>
          )}
          {sla?.is_paused && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
              <PauseCircle size={11} aria-hidden="true" />
              En mantenimiento
            </span>
          )}
          {isFull && sla?.paused_seconds ? (
            <span>Pausado: {formatIncidentDuration(sla.paused_seconds / 60)}</span>
          ) : null}
        </div>
      </div>

      {isFull ? (
        <div className="pt-2.5 border-t border-border/60 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
            <Clock size={12} aria-hidden="true" />
            <span>Plan vs real</span>
          </div>
          <SLAPlanVsRealTable incident={incident} />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 pt-1 border-t border-border/60 text-[11px]">
          <div className="min-w-0" title={formatIncidentExactUtc(incident.opened_at)}>
            <span className="block text-[11px] text-muted">Apertura</span>
            <span className="font-semibold text-fg truncate block">
              {formatIncidentUtcTime(incident.opened_at)}
            </span>
          </div>

          <div className="min-w-0">
            <span className="block text-[11px] text-muted">Respuesta (MTTA)</span>
            <span
              aria-live="off"
              className={`truncate block ${
                isImplicitResponse ? "text-muted" : alertTextToneClass(sla?.response.status)
              }`}
            >
              {isImplicitResponse
                ? "Implícita"
                : incident.acknowledged_at
                  ? formatIncidentDuration(sla?.response.actual_minutes)
                  : `Pendiente · ${formatIncidentDuration(sla?.response.target_minutes)}`}
            </span>
          </div>

          <div
            className="min-w-0"
            title={
              incident.mitigated_at
                ? formatIncidentExactUtc(incident.mitigated_at)
                : "Hito intermedio"
            }
          >
            <span className="block text-[11px] text-muted">Mitigación</span>
            <span className="font-semibold text-fg truncate block">
              {incident.mitigated_at ? formatIncidentUtcTime(incident.mitigated_at) : "—"}
            </span>
          </div>

          <div className="min-w-0">
            <span className="block text-[11px] text-muted">Resolución (MTTR)</span>
            <span
              aria-live="off"
              className={`truncate block ${alertTextToneClass(sla?.resolution.status)}`}
            >
              {isTerminal
                ? formatIncidentDuration(sla?.resolution.actual_minutes)
                : `En curso · ${formatIncidentDuration(sla?.resolution.target_minutes)}`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
