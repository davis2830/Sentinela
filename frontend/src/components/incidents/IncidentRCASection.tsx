import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import type { Incident, IncidentAttachment } from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import IncidentProbableCauseCard from "./IncidentProbableCauseCard";
import IncidentPostmortemDraftPanel from "./IncidentPostmortemDraftPanel";
import IncidentAttachmentGallery, {
  validateClientImageFile,
} from "./IncidentAttachmentGallery";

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
  onUploadRcaAttachment?: (file: File, caption?: string) => Promise<void>;
  onDeleteAttachment?: (attachmentId: string) => Promise<void>;
  isUploadingAttachment?: boolean;
  deletingAttachmentId?: string | null;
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
  onUploadRcaAttachment,
  onDeleteAttachment,
  isUploadingAttachment = false,
  deletingAttachmentId = null,
  showProbableCause = true,
}: IncidentRCASectionProps) {
  const rcaStatus = getRcaStatusMeta(incident);
  const [captionInput, setCaptionInput] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [localUploading, setLocalUploading] = useState(false);
  const [localDeletingId, setLocalDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const rcaAttachments = incident.rca_attachments || [];
  const busyUpload = isUploadingAttachment || localUploading;
  const activeDeletingId = deletingAttachmentId || localDeletingId;

  const handleUploadFile = async (file: File) => {
    setUploadError(null);
    const clientErr = validateClientImageFile(file);
    if (clientErr) {
      setUploadError(clientErr);
      return;
    }

    try {
      if (onUploadRcaAttachment) {
        await onUploadRcaAttachment(file, captionInput);
      } else {
        setLocalUploading(true);
        const formData = new FormData();
        formData.append("file", file);
        formData.append("scope", "rca");
        if (captionInput.trim()) formData.append("caption", captionInput.trim());
        await api.post(`incidents/${incident.id}/attachments/`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        const refreshed = await api.get(`incidents/${incident.id}/`);
        if (refreshed.data?.data && onIncidentUpdated) {
          onIncidentUpdated(refreshed.data.data as Incident);
        }
      }
      setCaptionInput("");
    } catch (err) {
      setUploadError(
        apiFailure(err)?.response?.data?.message ||
          "No se pudo subir la imagen de evidencia.",
      );
    } finally {
      setLocalUploading(false);
    }
  };

  const handleDelete = async (att: IncidentAttachment) => {
    setUploadError(null);
    try {
      if (onDeleteAttachment) {
        await onDeleteAttachment(att.id);
      } else {
        setLocalDeletingId(att.id);
        await api.delete(`incidents/${incident.id}/attachments/${att.id}/`);
        const refreshed = await api.get(`incidents/${incident.id}/`);
        if (refreshed.data?.data && onIncidentUpdated) {
          onIncidentUpdated(refreshed.data.data as Incident);
        }
      }
    } catch (err) {
      setUploadError(
        apiFailure(err)?.response?.data?.message ||
          "No se pudo eliminar la imagen.",
      );
    } finally {
      setLocalDeletingId(null);
    }
  };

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

      <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-3.5 text-xs">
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
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent font-semibold text-xs disabled:opacity-65 disabled:bg-surface-2/70 disabled:text-muted disabled:border-border disabled:cursor-not-allowed cursor-pointer transition-colors"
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

      {/* RCA & Postmortem visual evidence gallery */}
      <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-semibold text-fg flex items-center gap-1.5">
            <ImageIcon size={14} className="text-muted" aria-hidden="true" />
            Evidencia visual para RCA y Postmortem
          </h4>
          <span className="text-[11px] text-muted font-sans tabular-nums">
            {rcaAttachments.length === 1
              ? "1 imagen"
              : `${rcaAttachments.length} imágenes`}
          </span>
        </div>

        {uploadError && (
          <div className="flex items-center gap-1.5 text-[11px] text-down bg-down/10 border border-down/30 rounded-lg px-2.5 py-1.5">
            <AlertTriangle size={12} className="shrink-0" aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={captionInput}
            onChange={(e) => setCaptionInput(e.target.value)}
            placeholder="Descripción breve de la captura (opcional)..."
            maxLength={300}
            className="flex-1 min-w-[200px] bg-surface border border-border rounded-lg px-3 py-1.5 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUploadFile(file);
              e.target.value = "";
            }}
          />
          <AdminButton
            capability="incidents.update"
            type="button"
            disabled={busyUpload}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent font-medium text-xs disabled:opacity-50 cursor-pointer transition-colors shrink-0 !min-h-0"
          >
            {busyUpload ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <ImagePlus size={13} aria-hidden="true" />
            )}
            <span>{busyUpload ? "Subiendo..." : "Subir captura"}</span>
          </AdminButton>
        </div>

        {rcaAttachments.length > 0 ? (
          <IncidentAttachmentGallery
            attachments={rcaAttachments}
            size="md"
            onDelete={(att) => void handleDelete(att)}
            deletingId={activeDeletingId}
          />
        ) : (
          <p className="text-[11px] text-muted">
            Adjunta gráficas, trazas o capturas de consola para respaldar el postmortem (PNG, JPG, WEBP o GIF · máx. 5 MB).
          </p>
        )}
      </div>
    </div>
  );
}
