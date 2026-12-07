import { useEffect, useState } from "react";
import { Check, Copy, FileText, Loader2, Sparkles, Wand2 } from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import type { PostmortemDraft } from "../../types/incidents";
import IncidentSLABadge from "./IncidentSLABadge";
import IncidentAttachmentGallery from "./IncidentAttachmentGallery";
import { formatIncidentDuration } from "./incidentFormatters";

export default function IncidentPostmortemDraftPanel({
  incidentId,
  onApplyToRca,
}: {
  incidentId: string;
  onApplyToRca: (draft: {
    root_cause: string;
    resolution_summary: string;
    preventive_actions: string;
  }) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<PostmortemDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);

  // Reset draft whenever user switches to another incident
  useEffect(() => {
    setDraft(null);
    setError(null);
    setCopied(false);
    setApplied(false);
  }, [incidentId]);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setApplied(false);
    try {
      const res = await api.get<{ data?: PostmortemDraft }>(
        `incidents/${incidentId}/postmortem-draft/`,
      );
      if (res.data?.data) {
        setDraft(res.data.data);
      }
    } catch (err) {
      const fail = apiFailure(err);
      setError(
        fail.response?.data?.message ||
          "No se pudo generar el borrador de Postmortem.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!draft?.markdown) return;
    try {
      await navigator.clipboard.writeText(draft.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard unavailable */
    }
  };

  const handleApply = () => {
    if (!draft) return;
    onApplyToRca({
      root_cause: draft.suggested_root_cause,
      resolution_summary: draft.suggested_resolution_summary,
      preventive_actions: draft.suggested_preventive_actions,
    });
    setApplied(true);
    setTimeout(() => setApplied(false), 2000);
  };

  return (
    <div className="rounded-2xl border border-border bg-surface-2/60 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-accent shrink-0" aria-hidden="true" />
          <span className="font-semibold text-fg">Borrador automático de Postmortem</span>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-input bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors !min-h-0"
        >
          {loading ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Wand2 size={13} />
          )}
          <span>{draft ? "Regenerar borrador" : "Generar borrador"}</span>
        </button>
      </div>

      {error && (
        <p className="rounded-lg border border-warn/35 bg-warn/15 px-3 py-2 text-warn leading-relaxed">
          {error}
        </p>
      )}

      {draft && (
        <div className="space-y-3">
          {draft.sla_summary && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <IncidentSLABadge sla={draft.sla_summary} compact={false} />
              {draft.people_activity && draft.people_activity.length > 0 && (
                <span className="text-[11px] text-muted font-mono">
                  {draft.people_activity.length} personas involucradas
                </span>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
              <span className="block text-[10px] text-muted">Duración</span>
              <strong className="font-mono text-fg">
                {formatIncidentDuration(draft.metrics.duration_minutes)}
              </strong>
            </div>
            <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
              <span className="block text-[10px] text-muted">MTTA</span>
              <strong className="font-mono text-fg">
                {formatIncidentDuration(draft.metrics.mtta_minutes)}
              </strong>
            </div>
            <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
              <span className="block text-[10px] text-muted">MTTR</span>
              <strong className="font-mono text-fg">
                {formatIncidentDuration(draft.metrics.mttr_minutes)}
              </strong>
            </div>
            <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
              <span className="block text-[10px] text-muted">Eventos / Alertas</span>
              <strong className="font-mono text-fg">
                {draft.timeline.length} / {draft.metrics.alerts_count}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25 cursor-pointer transition-colors !min-h-0"
            >
              {applied ? <Check size={13} /> : <FileText size={13} />}
              <span>{applied ? "Aplicado al formulario RCA" : "Prellenar formulario RCA"}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-input bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:border-accent cursor-pointer !min-h-0"
            >
              {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
              <span>{copied ? "Markdown copiado" : "Copiar Markdown"}</span>
            </button>
          </div>

          {draft.attachments && draft.attachments.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-muted">
                Evidencia visual incluida ({draft.attachments.length})
              </div>
              <IncidentAttachmentGallery attachments={draft.attachments} size="sm" />
            </div>
          )}

          <details className="rounded-xl border border-border bg-surface overflow-hidden">
            <summary className="px-3 py-2 text-[11px] font-medium text-muted hover:text-fg cursor-pointer select-none">
              Ver vista previa en Markdown ({draft.timeline.length} eventos cronológicos)
            </summary>
            <pre className="border-t border-border p-3 text-[11px] font-mono text-fg overflow-x-auto whitespace-pre-wrap max-h-64 overflow-y-auto">
              {draft.markdown}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
