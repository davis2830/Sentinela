import { createPortal } from "react-dom";
import { Trash2, Loader2 } from "lucide-react";
import ModalSurface from "./ModalSurface";

interface ConfirmDeleteProps {
  title?: string;
  itemName: string;
  warning?: string;
  isOpen: boolean;
  isDeleting?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDelete({
  title = "Confirmar Eliminación",
  itemName,
  warning,
  isOpen,
  isDeleting = false,
  onConfirm,
  onClose,
}: ConfirmDeleteProps) {
  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <ModalSurface
        label={title}
        onClose={() => {
          if (!isDeleting) onClose();
        }}
        className="bg-surface border border-border rounded-xl p-6 w-full max-w-sm shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-down/15 border border-down/30 flex items-center justify-center">
            <Trash2 className="text-down" size={20} />
          </div>
          <h2 className="text-lg font-bold text-fg">{title}</h2>
        </div>
        <p className="text-muted text-sm mb-4 leading-relaxed">
          ¿Seguro que deseas eliminar{" "}
          <strong className="text-fg font-semibold">{itemName}</strong>?
          Esta acción no se puede deshacer.
        </p>
        {warning && (
          <div className="mb-5 rounded-lg border border-warn/30 bg-warn/15 p-3 text-xs text-warn leading-relaxed">
            {warning}
          </div>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="flex-1 py-2.5 border border-border-input rounded-lg text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="flex-1 py-2.5 bg-down text-accent-fg font-semibold rounded-lg text-sm hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isDeleting ? (
              <Loader2 className="animate-spin" size={18} />
            ) : (
              "Eliminar"
            )}
          </button>
        </div>
      </ModalSurface>
    </div>,
    document.body,
  );
}
