import React from "react";
import { Check, FileText, Loader2 } from "lucide-react";
import type { Incident } from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import IncidentProbableCauseCard from "./IncidentProbableCauseCard";
import IncidentPostmortemDraftPanel from "./IncidentPostmortemDraftPanel";

export interface IncidentRCASectionProps {
  incident: Incident;
  rcaRootCause: string;
  onRcaRootCauseChange: (val: string) => void;
  rcaResolutionSummary: string;
  onRcaResolutionSummaryChange: (val: string) => void;
  rcaPreventiveActions: string;
  onRcaPreventiveActionsChange: (val: string) => void;
  onSaveRca: (e: React.FormEvent) => void;
  isSavingRca: boolean;
  onNavigate: (path: string) => void;
  onIncidentUpdated?: (updated: Incident) => void;
  showProbableCause?: boolean;
}

const AUTO_DRAFT_MARKERS = [
  "pendiente de confirmación",
  "incidente aún abierto",
  "causa probable correlacionada",
  "hallazgo relacionado (confianza",
];

function getRcaStatusMeta(incident: Incident): {
  label: string;
  cls: string;
} | null {
  const root = (incident.root_cause || "").trim();
  const res = (incident.resolution_summary || "").trim();
  const prev = (incident.preventive_actions || "").trim();

  if (!root && !res && !prev) {
    return null;
  }

  const combined = `${root}\n${res}\n${prev}`.toLowerCase();
  const looksLikeAutoDraft = AUTO_DRAFT_MARKERS.some((marker) =>
    combined.includes(marker),
  );

  if (looksLikeAutoDraft) {
    return {
      label: "Borrador automático",
      cls: "bg-surface-2 text-muted border-border",
    };
  }

  const isClosedEnough =
    incident.status === "mitigated" ||
    incident.status === "resolved" ||
    incident.status === "closed";

  if (root && res && (isClosedEnough || Boolean(prev))) {
    return {
      label: "Documentado",
      cls: "bg-ok/15 text-ok border-ok/30",
    };
  }

  return {
    label: "En revisión",
    cls: "bg-warn/15 text-warn border-warn/30",
  };
}

export default function IncidentRCASection({
  incident,
  rcaRootCause,
  onRcaRootCauseChange,
  rcaResolutionSummary,
  onRcaResolutionSummaryChange,
  rcaPreventiveActions,
  onRcaPreventiveActionsChange,
  onSaveRca,
  isSavingRca,
  onNavigate,
  onIncidentUpdated,
  showProbableCause = true,
}: IncidentRCASectionProps) {
  const rcaStatus = getRcaStatusMeta(incident);

  return (
    <div className="space-y-4">
      {showProbableCause && (
        <IncidentProbableCauseCard
          incident={incident}
          onNavigate={onNavigate}
          onIncidentUpdated={onIncidentUpdated}
        />
      )}

      <IncidentPostmortemDraftPanel
        incidentId={incident.id}
        onApplyToRca={(draft) => {
          onRcaRootCauseChange(draft.root_cause);
          onRcaResolutionSummaryChange(draft.resolution_summary);
          onRcaPreventiveActionsChange(draft.preventive_actions);
        }}
      />

      <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3.5 text-xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-semibold text-fg flex items-center gap-1.5">
            <FileText size={14} className="text-muted" aria-hidden="true" />
            Análisis de Causa Raíz (RCA)
          </h4>
          {rcaStatus && (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${rcaStatus.cls}`}
            >
              {rcaStatus.label}
            </span>
          )}
        </div>
        <form onSubmit={onSaveRca} className="space-y-3">
          <div>
            <label className="block font-semibold text-muted mb-1">
              Causa raíz
            </label>
            <textarea
              rows={3}
              value={rcaRootCause}
              onChange={(e) => onRcaRootCauseChange(e.target.value)}
              placeholder="Describe la causa técnica identificada..."
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
            />
          </div>
          <div>
            <label className="block font-semibold text-muted mb-1">
              Resumen de resolución
            </label>
            <textarea
              rows={3}
              value={rcaResolutionSummary}
              onChange={(e) => onRcaResolutionSummaryChange(e.target.value)}
              placeholder="Acciones de mitigación ejecutadas..."
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
            />
          </div>
          <div>
            <label className="block font-semibold text-muted mb-1">
              Acciones preventivas
            </label>
            <textarea
              rows={3}
              value={rcaPreventiveActions}
              onChange={(e) => onRcaPreventiveActionsChange(e.target.value)}
              placeholder="Compromisos para evitar recurrencia..."
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
            />
          </div>
          <div className="flex justify-end">
            <AdminButton
              capability="incidents.update"
              type="submit"
              disabled={isSavingRca || !rcaRootCause.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent font-semibold text-xs disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isSavingRca ? (
                <Loader2 className="animate-spin" size={13} />
              ) : (
                <Check size={13} />
              )}
              Guardar RCA
            </AdminButton>
          </div>
        </form>
      </div>
    </div>
  );
}
