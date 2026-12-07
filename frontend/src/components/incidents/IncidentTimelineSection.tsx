import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ImagePlus,
  Loader2,
  MessageSquare,
  X,
} from "lucide-react";
import type {
  Incident,
  IncidentAttachment,
  IncidentTimelineEvent,
} from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import TimelineView from "./TimelineView";
import { validateClientImageFile } from "./IncidentAttachmentGallery";

const MAX_NOTE_IMAGES = 4;

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
}

export interface IncidentTimelineSectionProps {
  incident: Incident;
  timelineEvents: IncidentTimelineEvent[];
  isLoadingTimeline: boolean;
  noteInput: string;
  onNoteInputChange: (val: string) => void;
  onAddNote: (e: React.FormEvent, images?: File[]) => void;
  isAddingNote: boolean;
  onDeleteAttachment?: (attachment: IncidentAttachment) => void;
  deletingAttachmentId?: string | null;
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
  onDeleteAttachment,
  deletingAttachmentId = null,
  timelineFilterActor,
  onClearTimelineFilter,
  showDescription = true,
}: IncidentTimelineSectionProps) {
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasSubmittingRef = useRef(false);

  // Clear pending images when switching incidents or after a submission completes
  useEffect(() => {
    setPendingImages((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      return [];
    });
    setFileError(null);
  }, [incident.id]);

  useEffect(() => {
    if (wasSubmittingRef.current && !isAddingNote) {
      setPendingImages((prev) => {
        prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return [];
      });
      setFileError(null);
    }
    wasSubmittingRef.current = isAddingNote;
  }, [isAddingNote]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      setPendingImages((prev) => {
        prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return [];
      });
    };
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    setFileError(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const remainingSlots = MAX_NOTE_IMAGES - pendingImages.length;
    if (remainingSlots <= 0) {
      setFileError(`Puedes adjuntar hasta ${MAX_NOTE_IMAGES} imágenes por nota.`);
      return;
    }

    const accepted: PendingImage[] = [];
    for (const file of list) {
      if (accepted.length >= remainingSlots) {
        setFileError(`Solo se tomaron las primeras ${MAX_NOTE_IMAGES} imágenes.`);
        break;
      }
      const err = validateClientImageFile(file);
      if (err) {
        setFileError(err);
        continue;
      }
      accepted.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (accepted.length > 0) {
      setPendingImages((prev) => [...prev, ...accepted]);
    }
  };

  const removePendingImage = (id: string) => {
    setPendingImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    setFileError(null);
  };

  const canSubmit =
    !isAddingNote && (Boolean(noteInput.trim()) || pendingImages.length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onAddNote(
      e,
      pendingImages.length > 0 ? pendingImages.map((p) => p.file) : undefined,
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSubmit) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length > 0) {
      addFiles(pastedImages);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-4">
      {showDescription && incident.description && (
        <div className="rounded-xl border border-border bg-surface-2/40 p-3 text-xs">
          <div className="text-[11px] font-semibold text-muted mb-1">
            Descripción
          </div>
          <p className="text-fg whitespace-pre-wrap leading-relaxed">
            {incident.description}
          </p>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`bg-surface-2/60 border rounded-xl p-3.5 transition-colors ${
          isDragging ? "border-accent bg-accent/5" : "border-border"
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h4 className="text-xs font-semibold text-muted flex items-center gap-1.5">
            <MessageSquare size={13} className="text-muted" aria-hidden="true" />
            Agregar nota de bitácora
          </h4>
          <span className="text-[11px] text-muted">
            Pega o arrastra capturas (PNG, JPG, WEBP · máx. 5 MB)
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <textarea
            rows={2}
            placeholder="Escribe un avance técnico, mitigación o diagnóstico... (puedes pegar una captura con Ctrl+V)"
            value={noteInput}
            onChange={(e) => onNoteInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
          />

          {fileError && (
            <div className="flex items-center gap-1.5 text-[11px] text-down bg-down/10 border border-down/30 rounded-lg px-2.5 py-1.5">
              <AlertTriangle size={12} className="shrink-0" aria-hidden="true" />
              <span>{fileError}</span>
            </div>
          )}

          {pendingImages.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {pendingImages.map((item) => (
                <div
                  key={item.id}
                  className="relative w-16 h-16 rounded-lg border border-border bg-surface overflow-hidden group"
                >
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Quitar ${item.file.name}`}
                    onClick={() => removePendingImage(item.id)}
                    className="absolute top-0.5 right-0.5 p-0.5 rounded bg-surface/90 border border-border text-muted hover:text-down cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) {
                    addFiles(e.target.files);
                  }
                  e.target.value = "";
                }}
              />
              <AdminButton
                capability="incidents.update"
                type="button"
                disabled={isAddingNote || pendingImages.length >= MAX_NOTE_IMAGES}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border-input bg-surface text-muted hover:text-fg hover:border-accent text-xs font-medium disabled:opacity-50 cursor-pointer transition-colors !min-h-0"
              >
                <ImagePlus size={13} aria-hidden="true" />
                <span>
                  Adjuntar imagen
                  {pendingImages.length > 0
                    ? ` (${pendingImages.length}/${MAX_NOTE_IMAGES})`
                    : ""}
                </span>
              </AdminButton>
              <span className="text-[11px] text-muted hidden sm:inline">
                Ctrl+Enter para publicar
              </span>
            </div>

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
          onDeleteAttachment={onDeleteAttachment}
          deletingAttachmentId={deletingAttachmentId}
        />
      )}
    </div>
  );
}
