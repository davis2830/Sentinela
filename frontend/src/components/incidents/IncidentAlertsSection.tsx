import { ArrowUpRight, Bell } from "lucide-react";
import type { IncidentAlert } from "../../types/incidents";
import { RelativeTime, StatusPill } from "../common/module";

export interface IncidentAlertsSectionProps {
  linkedAlerts: IncidentAlert[];
  isLoading?: boolean;
  onNavigate?: (path: string) => void;
  onAfterNavigate?: () => void;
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
    <div className="space-y-2.5 text-xs">
      {linkedAlerts.length > 0 ? (
        <>
          {linkedAlerts.map((la) => (
            <div
              key={la.id}
              className="p-3 bg-surface-2/60 border border-border rounded-2xl flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-down/10 border border-down/20 text-down shrink-0">
                  <Bell size={13} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-fg block truncate">
                    {la.alert_title}
                  </span>
                  <div className="text-[11px] text-muted font-mono mt-0.5">
                    Vinculada <RelativeTime value={la.added_at} />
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
          ))}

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
