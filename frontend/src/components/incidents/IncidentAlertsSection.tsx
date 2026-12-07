import { ArrowUpRight, Bell, Clock, ShieldAlert } from "lucide-react";
import type { IncidentAlert } from "../../types/incidents";
import { RelativeTime, StatusPill } from "../common/module";
import {
  formatIncidentExactUtc,
  formatIncidentUtcDateTime,
  getModuleLabel,
} from "./incidentFormatters";

export interface IncidentAlertsSectionProps {
  linkedAlerts: IncidentAlert[];
  isLoading?: boolean;
  onNavigate?: (path: string) => void;
  onAfterNavigate?: () => void;
}

function getSeverityMeta(severity: IncidentAlert["alert_severity"]): {
  label: string;
  cls: string;
} {
  switch (severity) {
    case "critical":
      return {
        label: "Crítica",
        cls: "bg-down/15 text-down border-down/30",
      };
    case "warning":
      return {
        label: "Advertencia",
        cls: "bg-warn/15 text-warn border-warn/30",
      };
    default:
      return {
        label: "Info",
        cls: "bg-surface-2 text-muted border-border",
      };
  }
}

export default function IncidentAlertsSection({
  linkedAlerts,
  isLoading = false,
  onNavigate,
  onAfterNavigate,
}: IncidentAlertsSectionProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Cargando alertas vinculadas..."
        className="space-y-2.5 animate-pulse"
      >
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-border bg-surface-2/50 p-3 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="h-8 w-8 rounded-xl bg-surface-2 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-2/3 rounded bg-surface-2" />
                <div className="h-3 w-32 rounded bg-surface-2/70" />
              </div>
            </div>
            <div className="h-5 w-16 rounded-full bg-surface-2" />
          </div>
        ))}
        <span className="sr-only">Cargando alertas vinculadas...</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      {linkedAlerts.length > 0 ? (
        <>
          {linkedAlerts.map((la) => {
            const sev = getSeverityMeta(la.alert_severity);
            const triggeredIso = la.alert_triggered_at || la.added_at;
            return (
              <div
                key={la.id}
                className="p-3.5 bg-surface-2/60 border border-border rounded-2xl space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="p-2 rounded-xl bg-down/10 border border-down/20 text-down shrink-0 mt-0.5">
                      <Bell size={13} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-fg leading-snug">
                          {la.alert_title}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-medium ${sev.cls}`}
                        >
                          {sev.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[11px] text-muted font-sans tabular-nums">
                        <span
                          className="inline-flex items-center gap-1"
                          title={formatIncidentExactUtc(triggeredIso)}
                        >
                          <Clock size={11} aria-hidden="true" />
                          <span>
                            Disparada {formatIncidentUtcDateTime(triggeredIso)} (
                            <RelativeTime value={triggeredIso} className="font-sans" />)
                          </span>
                        </span>
                        {la.alert_target_type && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{getModuleLabel(la.alert_target_type)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <StatusPill
                    size="xs"
                    label={
                      la.alert_status === "resolved"
                        ? "Resuelta"
                        : la.alert_status === "acknowledged"
                          ? "Reconocida"
                          : "Activa"
                    }
                    tone={
                      la.alert_status === "resolved"
                        ? "success"
                        : la.alert_status === "acknowledged"
                          ? "warning"
                          : "danger"
                    }
                    shape={la.alert_status === "resolved" ? "check" : "alert"}
                  />
                </div>

                {la.alert_message && (
                  <p className="text-xs text-fg/90 leading-relaxed bg-surface border border-border/70 rounded-xl px-3 py-2 whitespace-pre-wrap">
                    {la.alert_message}
                  </p>
                )}

                {la.alert_rule_name && (
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <ShieldAlert size={11} className="shrink-0" aria-hidden="true" />
                    <span>
                      Regla: <strong className="font-medium text-fg">{la.alert_rule_name}</strong>
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {onNavigate && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  onNavigate("/alerts");
                  onAfterNavigate?.();
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                <span>Ver centro de alertas</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="bg-surface-2/40 border border-border rounded-2xl p-8 text-center text-muted space-y-2">
          <Bell size={20} className="mx-auto opacity-50" aria-hidden="true" />
          <p>No hay alertas vinculadas a este incidente.</p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => {
                onNavigate("/alerts");
                onAfterNavigate?.();
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline cursor-pointer"
            >
              <span>Explorar alertas activas</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
