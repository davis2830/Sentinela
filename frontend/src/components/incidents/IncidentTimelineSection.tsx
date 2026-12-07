import React from "react";
import { Check, Loader2, MessageSquare } from "lucide-react";
import type { Incident, IncidentTimelineEvent } from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import TimelineView from "./TimelineView";

export interface IncidentTimelineSectionProps {
  incident: Incident;
  timelineEvents: IncidentTimelineEvent[];
  isLoadingTimeline: boolean;
  noteInput: string;
  onNoteInputChange: (val: string) => void;
  onAddNote: (e: React.FormEvent) => void;
  isAddingNote: boolean;
  timelineFilterActor?: { userId?: string | null; name: string } | null;
  onClearTimelineFilter?: () => void;
  showDescription?: boolean;
}

export default function IncidentTimelineSection({
  incident,
  timelineEvents,
  isLoadingTimeline,
  noteInput,
  onNoteInputChange,
  onAddNote,
  isAddingNote,
  timelineFilterActor,
  onClearTimelineFilter,
  showDescription = true,
}: IncidentTimelineSectionProps) {
  const canSubmit = !isAddingNote && Boolean(noteInput.trim());

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSubmit) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <div className="space-y-4">
      {showDescription && incident.description && (
        <div className="rounded-2xl border border-border bg-surface-2/40 p-3 text-xs">
          <div className="text-[11px] font-semibold text-muted mb-1">
            Descripción
          </div>
          <p className="text-fg whitespace-pre-wrap leading-relaxed">
            {incident.description}
          </p>
        </div>
      )}

      <div className="bg-surface-2/60 border border-border rounded-2xl p-3.5">
        <h4 className="text-xs font-semibold text-muted mb-2 flex items-center gap-1.5">
          <MessageSquare size={13} className="text-muted" aria-hidden="true" />
          Agregar nota de bitácora
        </h4>
        <form onSubmit={onAddNote} className="space-y-2">
          <textarea
            rows={2}
            required
            placeholder="Escribe un avance técnico, mitigación o diagnóstico..."
            value={noteInput}
            onChange={(e) => onNoteInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-muted">
              Ctrl+Enter para publicar
            </span>
            <AdminButton
              capability="incidents.update"
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent font-semibold text-xs disabled:opacity-70 disabled:bg-surface-2/70 disabled:text-muted disabled:border-border disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isAddingNote ? (
                <Loader2 className="animate-spin" size={13} />
              ) : (
                <Check size={13} />
              )}
              Publicar nota
            </AdminButton>
          </div>
        </form>
      </div>

      {isLoadingTimeline ? (
        <div
          role="status"
          aria-label="Cargando bitácora..."
          className="space-y-2.5 animate-pulse"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-border bg-surface-2/50 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-3 w-36 rounded bg-surface-2" />
                <div className="h-3 w-20 rounded bg-surface-2/70" />
              </div>
              <div className="h-3 w-4/5 rounded bg-surface-2/80" />
            </div>
          ))}
          <span className="sr-only">Cargando bitácora...</span>
        </div>
      ) : (
        <TimelineView
          events={timelineEvents}
          filterActor={timelineFilterActor}
          onClearFilter={onClearTimelineFilter}
        />
      )}
    </div>
  );
}
