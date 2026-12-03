import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  PauseCircle,
  XCircle,
} from "lucide-react";
import type { IncidentSLASummary, SLAOverallStatus } from "../../types/incidents";
import { formatIncidentDuration } from "./incidentFormatters";

interface IncidentSLABadgeProps {
  sla?: IncidentSLASummary | null;
  compact?: boolean;
  showEstimatedTag?: boolean;
}

function getStatusVisual(status: SLAOverallStatus) {
  switch (status) {
    case "met":
      return {
        icon: CheckCircle2,
        pillClass: "bg-ok/15 text-ok border-ok/30",
        shortLabel: "Dentro de SLA",
      };
    case "partial":
      return {
        icon: AlertTriangle,
        pillClass: "bg-warn/15 text-warn border-warn/30",
        shortLabel: "SLA parcial",
      };
    case "breached":
      return {
        icon: XCircle,
        pillClass: "bg-down/15 text-down border-down/30",
        shortLabel: "Fuera de SLA",
      };
    case "at_risk":
      return {
        icon: AlertTriangle,
        pillClass: "bg-warn/15 text-warn border-warn/30",
        shortLabel: "En riesgo",
      };
    case "paused":
      return {
        icon: PauseCircle,
        pillClass: "bg-surface-2 text-muted border-border",
        shortLabel: "SLA pausado",
      };
    case "on_track":
    default:
      // Neutral clock when open & on track (never green until resolved!)
      return {
        icon: Clock,
        pillClass: "bg-surface-2 text-fg border-border",
        shortLabel: "En curso",
      };
  }
}

export default function IncidentSLABadge({
  sla,
  compact = true,
  showEstimatedTag = true,
}: IncidentSLABadgeProps) {
  if (!sla) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-surface-2 text-muted border-border">
        <Clock size={11} aria-hidden="true" />
        <span>Sin SLA</span>
      </span>
    );
  }

  const visual = getStatusVisual(sla.overall_status);
  const Icon = visual.icon;

  const responseHint = sla.response.is_implicit
    ? "Resp: Implícita al resolver"
    : sla.response.actual_minutes !== null && sla.response.actual_minutes !== undefined
    ? `Resp: ${formatIncidentDuration(sla.response.actual_minutes)}/${formatIncidentDuration(sla.response.target_minutes)}`
    : `Resp: Pendiente (meta ${formatIncidentDuration(sla.response.target_minutes)})`;

  const resolutionHint = sla.is_resolved
    ? `Res: ${formatIncidentDuration(sla.resolution.actual_minutes)}/${formatIncidentDuration(sla.resolution.target_minutes)}`
    : `Res: meta ${formatIncidentDuration(sla.resolution.target_minutes)}`;

  const metricHint = `${sla.verdict_label} · ${responseHint} · ${resolutionHint}${
    sla.is_estimated ? " · Estimado con metas por defecto" : ""
  }`;

  let compactText = visual.shortLabel;
  if (!sla.is_resolved) {
    if (sla.overall_status === "paused") {
      compactText = "Pausado";
    } else if (sla.overall_status === "breached") {
      const over =
        sla.resolution.status === "breached"
          ? sla.resolution.overdue_minutes
          : sla.response.overdue_minutes;
      compactText = over > 0 ? `Fuera +${formatIncidentDuration(over)}` : "Fuera de SLA";
    } else if (sla.overall_status === "at_risk") {
      const rem =
        sla.resolution.status === "at_risk"
          ? sla.resolution.remaining_minutes
          : sla.response.remaining_minutes;
      compactText = `Riesgo · ${formatIncidentDuration(Math.max(0, rem))}`;
    } else {
      const responseDone =
        sla.response.status === "met" || sla.response.status === "breached";
      const activeMetric = responseDone ? sla.resolution : sla.response;
      const metricPrefix = responseDone ? "Resolución en" : "Respuesta en";
      compactText = `${metricPrefix} ${formatIncidentDuration(Math.max(0, activeMetric.remaining_minutes))}`;
    }
  }

  return (
    <span
      aria-live="off"
      title={metricHint}
      className={`inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      } ${visual.pillClass}`}
    >
      <Icon size={compact ? 11 : 13} className="shrink-0" aria-hidden="true" />
      <span>{compact ? compactText : sla.verdict_label}</span>
      {sla.is_estimated && showEstimatedTag && (
        <span className="text-[10px] opacity-75">(est.)</span>
      )}
    </span>
  );
}
