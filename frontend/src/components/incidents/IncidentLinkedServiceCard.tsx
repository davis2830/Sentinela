import { ExternalLink } from "lucide-react";
import type { Incident } from "../../types/incidents";
import { getIncidentModuleIcon } from "./incidentMeta";
import { getModuleLabel, getModuleRouteWithTarget } from "./incidentFormatters";

export interface IncidentLinkedServiceCardProps {
  incident: Incident;
  onNavigate: (path: string) => void;
  onAfterNavigate?: () => void;
  getModuleRoute?: (targetType?: string, targetId?: string | null) => string | null;
  surfaceClassName?: string;
}

export default function IncidentLinkedServiceCard({
  incident,
  onNavigate,
  onAfterNavigate,
  getModuleRoute,
  surfaceClassName = "bg-surface-2/60",
}: IncidentLinkedServiceCardProps) {
  const moduleRoute =
    getModuleRoute?.(incident.target_type, incident.target_id) ||
    getModuleRouteWithTarget(incident.target_type, incident.target_id);

  return (
    <div
      className={`${surfaceClassName} border border-border rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="p-2 rounded-xl bg-surface-2 border border-border shrink-0">
          {getIncidentModuleIcon(incident.target_type, 15)}
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Servicio impactado
          </div>
          <div
            className="font-semibold text-fg truncate"
            title={incident.impacted_service || "Infraestructura general"}
          >
            {incident.impacted_service || "Infraestructura general"}
          </div>
          <div className="text-[11px] text-muted">
            Módulo: {getModuleLabel(incident.target_type)}
          </div>
        </div>
      </div>

      {moduleRoute && (
        <button
          type="button"
          onClick={() => {
            onNavigate(moduleRoute);
            onAfterNavigate?.();
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-surface border border-border-input hover:border-accent text-muted hover:text-accent rounded-lg text-xs font-medium shrink-0 cursor-pointer transition-colors"
        >
          <span>Ver recurso</span>
          <ExternalLink size={11} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
