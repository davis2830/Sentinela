import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Expand, Image as ImageIcon, Loader2, Trash2, X } from "lucide-react";
import { api } from "../../services/api";
import type { IncidentAttachment } from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import {
  formatIncidentExactUtc,
  formatIncidentUtcDateTime,
} from "./incidentFormatters";

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateClientImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return `"${file.name}": formato no permitido. Usa PNG, JPG, WEBP o GIF.`;
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return `"${file.name}": supera el límite de 5 MB.`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function useAttachmentBlobUrl(attachment: IncidentAttachment) {
  const { data: blob, isLoading, isError } = useQuery<Blob>({
    queryKey: ["incident-attachment-blob", attachment.id],
    queryFn: async () => {
      const response = await api.get(attachment.file_url, {
        responseType: "blob",
      });
      return response.data as Blob;
    },
    staleTime: 10 * 60_000,
    gcTime: 15 * 60_000,
    retry: 1,
  });

  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return { objectUrl, isLoading, isError };
}

function AttachmentThumbnail({
  attachment,
  size,
  onOpen,
  onDelete,
  isDeleting,
}: {
  attachment: IncidentAttachment;
  size: "sm" | "md";
  onOpen: () => void;
  onDelete?: (attachment: IncidentAttachment) => void;
  isDeleting?: boolean;
}) {
  const { objectUrl, isLoading, isError } = useAttachmentBlobUrl(attachment);
  const heightCls = size === "sm" ? "h-20" : "h-28";

  return (
    <div className="group relative rounded-xl border border-border bg-surface overflow-hidden">
      <button
        type="button"
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          onOpen();
        }}
        title={attachment.caption || attachment.original_filename}
        className={`block w-full ${heightCls} bg-surface-2/60 relative cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-accent`}
      >
        {isLoading ? (
          <div className="w-full h-full grid place-items-center text-muted animate-pulse">
            <ImageIcon size={16} aria-hidden="true" />
          </div>
        ) : isError || !objectUrl ? (
          <div className="w-full h-full grid place-items-center text-[11px] text-muted px-2 text-center">
            No disponible
          </div>
        ) : (
          <img
            src={objectUrl}
            alt={attachment.caption || attachment.original_filename}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        )}
        <span className="absolute inset-0 bg-bg/0 group-hover:bg-bg/35 transition-colors grid place-items-center opacity-0 group-hover:opacity-100">
          <span className="p-1.5 rounded-lg bg-surface/90 border border-border text-fg">
            <Expand size={13} aria-hidden="true" />
          </span>
        </span>
      </button>

      {onDelete && (
        <AdminButton
          capability="incidents.update"
          type="button"
          disabled={isDeleting}
          title="Eliminar imagen"
          aria-label={`Eliminar ${attachment.original_filename}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(attachment);
          }}
          className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-surface/90 border border-border text-muted hover:text-down hover:border-down/40 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer !min-h-0"
        >
          {isDeleting ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <Trash2 size={11} />
          )}
        </AdminButton>
      )}

      {(attachment.caption || size === "md") && (
        <div className="px-2 py-1.5 border-t border-border/60 bg-surface text-[11px]">
          <p
            className="text-fg truncate font-medium"
            title={attachment.caption || attachment.original_filename}
          >
            {attachment.caption || attachment.original_filename}
          </p>
          {size === "md" && (
            <p className="text-muted text-[10px] font-sans tabular-nums truncate">
              {formatFileSize(attachment.size_bytes)}
              {attachment.width && attachment.height
                ? ` · ${attachment.width}×${attachment.height}`
                : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AttachmentLightbox({
  attachment,
  onClose,
}: {
  attachment: IncidentAttachment;
  onClose: () => void;
}) {
  const { objectUrl, isLoading } = useAttachmentBlobUrl(attachment);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={attachment.caption || attachment.original_filename}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-border bg-surface shadow-2xl overflow-hidden"
      >
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-3 bg-surface-2/40">
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-semibold text-fg truncate">
              {attachment.caption || attachment.original_filename}
            </h3>
            <p className="text-[11px] text-muted font-sans tabular-nums truncate">
              {attachment.original_filename} · {formatFileSize(attachment.size_bytes)}
              {attachment.width && attachment.height
                ? ` · ${attachment.width}×${attachment.height}`
                : ""}
              {attachment.uploaded_by_name ? ` · por ${attachment.uploaded_by_name}` : ""}
              {attachment.created_at ? (
                <span title={formatIncidentExactUtc(attachment.created_at)}>
                  {" "}
                  · {formatIncidentUtcDateTime(attachment.created_at)}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {objectUrl && (
              <a
                href={objectUrl}
                download={attachment.original_filename}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border-input bg-surface text-fg hover:border-accent hover:text-accent text-xs font-medium transition-colors"
              >
                <Download size={13} aria-hidden="true" />
                <span>Descargar</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa"
              className="p-1.5 rounded-lg border border-border bg-surface text-muted hover:text-fg cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-4 grid place-items-center bg-surface-2/30 min-h-[260px]">
          {isLoading || !objectUrl ? (
            <Loader2 size={22} className="animate-spin text-muted" />
          ) : (
            <img
              src={objectUrl}
              alt={attachment.caption || attachment.original_filename}
              className="max-w-full max-h-[72vh] object-contain rounded-lg border border-border/60"
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface IncidentAttachmentGalleryProps {
  attachments?: IncidentAttachment[];
  size?: "sm" | "md";
  onDelete?: (attachment: IncidentAttachment) => void;
  deletingId?: string | null;
}

export default function IncidentAttachmentGallery({
  attachments = [],
  size = "sm",
  onDelete,
  deletingId = null,
}: IncidentAttachmentGalleryProps) {
  const [preview, setPreview] = useState<IncidentAttachment | null>(null);

  if (!attachments || attachments.length === 0) return null;

  const gridCls =
    size === "sm"
      ? "grid grid-cols-2 sm:grid-cols-4 gap-2"
      : "grid grid-cols-2 sm:grid-cols-3 gap-2.5";

  return (
    <>
      <div className={gridCls}>
        {attachments.map((att) => (
          <AttachmentThumbnail
            key={att.id}
            attachment={att}
            size={size}
            onOpen={() => setPreview(att)}
            onDelete={onDelete}
            isDeleting={deletingId === att.id}
          />
        ))}
      </div>

      {preview && (
        <AttachmentLightbox
          attachment={preview}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
