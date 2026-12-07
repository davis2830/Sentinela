import { Clock, PauseCircle } from "lucide-react";
import type { Incident } from "../../types/incidents";
import IncidentSLABadge from "./IncidentSLABadge";
import {
  formatIncidentDuration,
  formatIncidentExactUtc,
  formatIncidentUtcClock,
  formatIncidentUtcDay,
  formatIncidentUtcTime,
  isSameUtcDay,
} from "./incidentFormatters";

function alertTextToneClass(status?: string): string {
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

function formatMilestoneRelativeClock(
  iso: string | null | undefined,
  referenceIso: string | null | undefined,
): string {
  if (!iso) return "—";
  const hhmm = formatIncidentUtcClock(iso);
  if (referenceIso && !isSameUtcDay(iso, referenceIso)) {
    return `${formatIncidentUtcDay(iso)}, ${hhmm}`;
  }
  return hhmm;
}

function computeElapsedMinutes(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): number | null {
  if (!startIso || !endIso) return null;
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  return Math.round((e - s) / 60000);
}

function SLAPlanVsRealTable({ incident }: { incident: Incident }) {
  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const sla = incident.sla_summary;
  const isImplicitResponse =
    Boolean(sla?.response.is_implicit) || (isTerminal && !incident.acknowledged_at);
  const refIso = incident.opened_at;

  const mitigatedElapsed = computeElapsedMinutes(
    incident.opened_at,
    incident.mitigated_at,
  );

  const responseBreachedOpen =
    !incident.acknowledged_at &&
    !isTerminal &&
    sla?.response.status === "breached";

  const resolutionBreachedOpen =
    !isTerminal &&
    !(incident.resolved_at || incident.closed_at) &&
    sla?.resolution.status === "breached";

  const responseActualText = isImplicitResponse
    ? "Implícita"
    : incident.acknowledged_at
      ? formatMilestoneRelativeClock(incident.acknowledged_at, refIso)
      : responseBreachedOpen
        ? sla?.response.overdue_minutes && sla.response.overdue_minutes > 0
          ? `Vencida · ${formatIncidentDuration(sla.response.overdue_minutes)}`
          : "Vencida"
        : "Pendiente";

  const resolutionActualText =
    incident.resolved_at || incident.closed_at
      ? formatMilestoneRelativeClock(
          incident.resolved_at || incident.closed_at,
          refIso,
        )
      : resolutionBreachedOpen
        ? sla?.resolution.overdue_minutes && sla.resolution.overdue_minutes > 0
          ? `Vencida · ${formatIncidentDuration(sla.resolution.overdue_minutes)}`
          : "Vencida"
        : "En curso";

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
      actualText: formatIncidentUtcClock(incident.opened_at),
      actualTitle: formatIncidentExactUtc(incident.opened_at),
      actualCls: "text-fg font-medium",
    },
    {
      id: "response",
      label: "Respuesta",
      dotCls: dotToneClass(sla?.response.status),
      limitText: formatMilestoneRelativeClock(sla?.response.due_at, refIso),
      limitTitle: sla?.response.due_at
        ? formatIncidentExactUtc(sla.response.due_at)
        : undefined,
      actualText: responseActualText,
      actualSub:
        !isImplicitResponse && incident.acknowledged_at
          ? formatIncidentDuration(sla?.response.actual_minutes)
          : undefined,
      actualTitle: incident.acknowledged_at
        ? formatIncidentExactUtc(incident.acknowledged_at)
        : responseBreachedOpen && sla?.response.due_at
          ? `Límite ${formatIncidentUtcTime(sla.response.due_at)} (${formatIncidentExactUtc(sla.response.due_at)})`
          : undefined,
      actualCls:
        isImplicitResponse
          ? "text-muted"
          : incident.acknowledged_at || responseBreachedOpen
            ? alertTextToneClass(sla?.response.status)
            : "text-muted",
    },
    {
      id: "mitigated",
      label: "Mitigación",
      // Neutral dot: mitigation is an intermediate milestone without an SLA target
      dotCls: incident.mitigated_at ? "bg-muted" : "bg-border-input",
      limitText: "—",
      actualText: incident.mitigated_at
        ? formatMilestoneRelativeClock(incident.mitigated_at, refIso)
        : "Sin registrar",
      actualSub:
        incident.mitigated_at && mitigatedElapsed !== null
          ? `+${formatIncidentDuration(mitigatedElapsed)}`
          : undefined,
      actualTitle: incident.mitigated_at
        ? formatIncidentExactUtc(incident.mitigated_at)
        : undefined,
      actualCls: incident.mitigated_at ? "text-fg font-medium" : "text-muted",
    },
    {
      id: "resolution",
      label: "Resolución",
      dotCls: dotToneClass(sla?.resolution.status),
      limitText: formatMilestoneRelativeClock(sla?.resolution.due_at, refIso),
      limitTitle: sla?.resolution.due_at
        ? formatIncidentExactUtc(sla.resolution.due_at)
        : undefined,
      actualText: resolutionActualText,
      actualSub:
        incident.resolved_at || incident.closed_at
          ? formatIncidentDuration(sla?.resolution.actual_minutes)
          : undefined,
      actualTitle:
        incident.resolved_at || incident.closed_at
          ? formatIncidentExactUtc(incident.resolved_at || incident.closed_at)
          : resolutionBreachedOpen && sla?.resolution.due_at
            ? `Límite ${formatIncidentUtcTime(sla.resolution.due_at)} (${formatIncidentExactUtc(sla.resolution.due_at)})`
            : undefined,
      actualCls:
        incident.resolved_at || incident.closed_at || resolutionBreachedOpen
          ? alertTextToneClass(sla?.resolution.status)
          : sla?.resolution.status === "at_risk"
            ? alertTextToneClass(sla.resolution.status)
            : "text-muted",
    },
  ];

  return (
    <div className="space-y-1.5 font-sans tabular-nums">
      <div className="grid grid-cols-[minmax(0,1fr)_78px_108px] gap-2 px-1 text-[11px] font-medium text-muted">
        <span>Hito</span>
        <span className="text-right">Límite</span>
        <span className="text-right">Real</span>
      </div>

      <ol className="divide-y divide-border/50">
        {rows.map((row) => (
          <li
            key={row.id}
            className="grid grid-cols-[minmax(0,1fr)_78px_108px] gap-2 items-baseline py-2 px-1 text-[11px]"
          >
            <span className="inline-flex items-center gap-2 min-w-0 text-fg">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${row.dotCls}`}
                aria-hidden="true"
              />
              <span className="truncate text-muted font-medium">{row.label}</span>
            </span>

            <span
              className="text-right text-muted whitespace-nowrap"
              title={row.limitTitle}
            >
              {row.limitText}
            </span>

            <span
              className={`text-right ${row.actualCls}`}
              title={row.actualTitle}
            >
              <span className="whitespace-nowrap">{row.actualText}</span>
              {row.actualSub && (
                <span className="block text-[11px] text-muted font-normal whitespace-nowrap">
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
  const baseDay = formatIncidentUtcDay(incident.opened_at);
  return (
    <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold text-fg flex items-center gap-1.5">
          <Clock size={14} className="text-muted" aria-hidden="true" />
          <span>Plan vs real{baseDay ? ` · ${baseDay} UTC` : " · UTC"}</span>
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
  const baseDay = formatIncidentUtcDay(incident.opened_at);
  const showMitigatedClockNote = incident.status === "mitigated";

  return (
    <section
      aria-label="Resumen de SLA"
      className={
        isFull
          ? "rounded-xl border border-border bg-surface p-4 space-y-3 text-xs"
          : "rounded-xl border border-border bg-surface-2/40 px-2.5 py-2 space-y-1.5 font-sans tabular-nums"
      }
    >
      <div className="space-y-1.5">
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

        {showMitigatedClockNote && (
          <p className="text-[11px] text-muted leading-snug">
            La mitigación no detiene el reloj; resuelve el incidente para cerrar la medición.
          </p>
        )}
      </div>

      {isFull ? (
        <div className="pt-2.5 border-t border-border/60 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock size={12} aria-hidden="true" />
              <span>Plan vs real</span>
            </span>
            <span className="font-normal">
              {baseDay ? `${baseDay} · UTC` : "UTC"}
            </span>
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
                : sla?.resolution.status === "breached"
                  ? `Vencida · ${formatIncidentDuration(sla.resolution.overdue_minutes)}`
                  : `En curso · ${formatIncidentDuration(sla?.resolution.target_minutes)}`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
