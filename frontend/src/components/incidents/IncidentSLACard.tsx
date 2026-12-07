import { Clock, PauseCircle } from "lucide-react";
import type { Incident } from "../../types/incidents";
import IncidentSLABadge from "./IncidentSLABadge";
import {
  formatExactDate,
  formatIncidentDuration,
  formatUserDateTime,
  formatUserTime,
} from "./incidentFormatters";

function metricToneClass(status?: string): string {
  switch (status) {
    case "breached":
      return "text-down";
    case "at_risk":
      return "text-warn";
    case "met":
      return "text-ok";
    default:
      return "text-fg";
  }
}

function timelineDotClass(status?: string): string {
  switch (status) {
    case "met":
      return "bg-ok";
    case "breached":
      return "bg-down";
    case "at_risk":
      return "bg-warn";
    default:
      return "bg-muted";
  }
}

function SLATimelineList({ incident }: { incident: Incident }) {
  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const sla = incident.sla_summary;
  const isImplicitResponse =
    Boolean(sla?.response.is_implicit) || (isTerminal && !incident.acknowledged_at);

  return (
    <ol className="relative pl-5 space-y-3 before:absolute before:left-1.5 before:top-1.5 before:bottom-1.5 before:w-px before:bg-border">
      <li className="relative flex items-baseline justify-between gap-2 flex-wrap">
        <span className="absolute -left-5 top-1.5 w-2.5 h-2.5 rounded-full bg-fg border-2 border-surface" />
        <span className="font-medium text-muted">Apertura</span>
        <span
          className="font-mono text-[11px] text-fg tabular-nums"
          title={formatExactDate(incident.opened_at)}
        >
          {formatUserDateTime(incident.opened_at)}
        </span>
      </li>

      <li className="relative flex items-baseline justify-between gap-2 flex-wrap">
        <span
          className={`absolute -left-5 top-1.5 w-2.5 h-2.5 rounded-full border-2 border-surface ${timelineDotClass(sla?.response.status)}`}
        />
        <div>
          <span className="font-medium text-muted">Respuesta (MTTA)</span>
          {sla?.response.due_at && (
            <span
              className="block text-[10px] text-muted font-mono tabular-nums"
              title={formatExactDate(sla.response.due_at)}
            >
              Límite: {formatUserDateTime(sla.response.due_at)}
            </span>
          )}
        </div>
        {isImplicitResponse ? (
          <span className="font-sans text-[11px] text-muted text-right">
            Implícita al resolver
          </span>
        ) : incident.acknowledged_at ? (
          <span
            className="font-mono text-[11px] text-fg text-right tabular-nums"
            title={formatExactDate(incident.acknowledged_at)}
          >
            {formatUserTime(incident.acknowledged_at)} (
            <span className={metricToneClass(sla?.response.status)}>
              {formatIncidentDuration(sla?.response.actual_minutes)}
            </span>
            )
          </span>
        ) : (
          <span className="font-sans text-[11px] text-muted text-right">
            Pendiente
            {sla?.response.target_minutes
              ? ` · meta ${formatIncidentDuration(sla.response.target_minutes)}`
              : ""}
          </span>
        )}
      </li>

      <li className="relative flex items-baseline justify-between gap-2 flex-wrap">
        <span
          className={`absolute -left-5 top-1.5 w-2.5 h-2.5 rounded-full border-2 border-surface ${
            incident.mitigated_at ? "bg-accent" : "bg-border"
          }`}
        />
        <span className="font-medium text-muted">Mitigación</span>
        {incident.mitigated_at ? (
          <span
            className="font-mono text-[11px] text-fg tabular-nums"
            title={formatExactDate(incident.mitigated_at)}
          >
            {formatUserDateTime(incident.mitigated_at)}
          </span>
        ) : (
          <span className="font-sans text-[11px] text-muted">
            Sin registrar
          </span>
        )}
      </li>

      <li className="relative flex items-baseline justify-between gap-2 flex-wrap">
        <span
          className={`absolute -left-5 top-1.5 w-2.5 h-2.5 rounded-full border-2 border-surface ${timelineDotClass(sla?.resolution.status)}`}
        />
        <div>
          <span className="font-medium text-muted">Resolución (MTTR)</span>
          {sla?.resolution.due_at && (
            <span
              className="block text-[10px] text-muted font-mono tabular-nums"
              title={formatExactDate(sla.resolution.due_at)}
            >
              Límite: {formatUserDateTime(sla.resolution.due_at)}
            </span>
          )}
        </div>
        {incident.resolved_at || incident.closed_at ? (
          <span
            className="font-mono text-[11px] text-fg text-right tabular-nums"
            title={formatExactDate(incident.resolved_at || incident.closed_at || "")}
          >
            {formatUserTime(incident.resolved_at || incident.closed_at || "")} (
            <span className={metricToneClass(sla?.resolution.status)}>
              {formatIncidentDuration(sla?.resolution.actual_minutes)}
            </span>
            )
          </span>
        ) : (
          <span className="font-sans text-[11px] text-muted text-right">
            En curso
            {sla?.resolution.target_minutes
              ? ` · meta ${formatIncidentDuration(sla.resolution.target_minutes)}`
              : ""}
          </span>
        )}
      </li>
    </ol>
  );
}

export function IncidentSLATimelineCard({ incident }: { incident: Incident }) {
  const sla = incident.sla_summary;
  return (
    <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold text-fg flex items-center gap-1.5">
          <Clock size={14} className="text-muted" aria-hidden="true" />
          Línea de tiempo SLA (plan y real)
        </h4>
        {sla?.paused_seconds ? (
          <span className="text-[11px] font-mono text-muted tabular-nums">
            Pausado: {formatIncidentDuration(sla.paused_seconds / 60)}
          </span>
        ) : null}
      </div>
      <SLATimelineList incident={incident} />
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
          : "rounded-xl border border-border bg-surface-2/40 px-2.5 py-2 space-y-1.5"
      }
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <IncidentSLABadge sla={sla} compact={false} />
        <div className="flex items-center gap-1.5 text-[11px] text-muted font-mono flex-wrap">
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
            <span className="tabular-nums">
              Pausado: {formatIncidentDuration(sla.paused_seconds / 60)}
            </span>
          ) : null}
        </div>
      </div>

      {isFull ? (
        <div className="pt-3 border-t border-border/60 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
            <Clock size={12} aria-hidden="true" />
            <span>Plan vs real</span>
          </div>
          <SLATimelineList incident={incident} />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 pt-1 border-t border-border/60 text-[11px]">
          <div className="min-w-0" title={formatExactDate(incident.opened_at)}>
            <span className="block text-[10px] text-muted">Apertura</span>
            <span className="font-mono font-semibold text-fg truncate block tabular-nums">
              {formatUserTime(incident.opened_at)}
            </span>
          </div>

          <div className="min-w-0">
            <span className="block text-[10px] text-muted">Respuesta (MTTA)</span>
            <span
              aria-live="off"
              className={`font-mono font-semibold truncate block tabular-nums ${
                isImplicitResponse ? "text-muted" : metricToneClass(sla?.response.status)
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
                ? formatExactDate(incident.mitigated_at)
                : "Hito intermedio"
            }
          >
            <span className="block text-[10px] text-muted">Mitigación</span>
            <span className="font-mono font-semibold text-fg truncate block tabular-nums">
              {incident.mitigated_at ? formatUserTime(incident.mitigated_at) : "—"}
            </span>
          </div>

          <div className="min-w-0">
            <span className="block text-[10px] text-muted">Resolución (MTTR)</span>
            <span
              aria-live="off"
              className={`font-mono font-semibold truncate block tabular-nums ${metricToneClass(sla?.resolution.status)}`}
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
