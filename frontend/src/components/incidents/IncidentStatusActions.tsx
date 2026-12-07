import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import type { Incident, IncidentStatus } from "../../types/incidents";
import AdminButton from "../common/AdminButton";
import { LIFECYCLE_STEPS } from "./incidentMeta";
import { NEXT_STATUS_MAP } from "./incidentFormatters";

const CONTEXTUAL_PRIMARY_LABELS: Partial<Record<IncidentStatus, string>> = {
  investigating: "Marcar identificado",
  identified: "Marcar mitigado",
  mitigated: "Resolver incidente",
  resolved: "Cerrar incidente",
};

export interface IncidentStatusActionsProps {
  incident: Incident;
  isUpdatingStatus: boolean;
  isAcknowledging?: boolean;
  onAcknowledge?: (incident: Incident) => void;
  onStatusChange: (status: IncidentStatus, resolutionSummary?: string) => void;
  onRequestTerminalStatus: (status: "resolved" | "closed") => void;
  size?: "sm" | "md";
  contextualPrimary?: boolean;
}

export default function IncidentStatusActions({
  incident,
  isUpdatingStatus,
  isAcknowledging = false,
  onAcknowledge,
  onStatusChange,
  onRequestTerminalStatus,
  size = "sm",
  contextualPrimary = false,
}: IncidentStatusActionsProps) {
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStatusMenuOpen(false);
  }, [incident.id]);

  useEffect(() => {
    const closeMenu = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    };
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setStatusMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEsc);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEsc);
    };
  }, []);

  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const needsAck = !isTerminal && !incident.acknowledged_at;
  const nextStatus = NEXT_STATUS_MAP[incident.status];
  const contextualLabel =
    contextualPrimary && !needsAck ? CONTEXTUAL_PRIMARY_LABELS[incident.status] : undefined;

  const handleQuickAcknowledge = () => {
    if (onAcknowledge) {
      onAcknowledge(incident);
    } else {
      onStatusChange("investigating");
    }
  };

  const handleSelectOption = (targetStatus: IncidentStatus) => {
    setStatusMenuOpen(false);
    if (targetStatus === "resolved" || targetStatus === "closed") {
      onRequestTerminalStatus(targetStatus);
      return;
    }
    onStatusChange(targetStatus);
  };

  const handleContextualPrimary = () => {
    if (!nextStatus) return;
    handleSelectOption(nextStatus);
  };

  const btnPadding = size === "md" ? "px-3 py-1.5" : "px-2.5 py-1";
  const hasSplitPrimary =
    contextualPrimary && (needsAck || Boolean(contextualLabel && nextStatus));

  const dropdownMenu = statusMenuOpen ? (
    <div className="absolute right-0 mt-1.5 w-48 bg-surface border border-border rounded-xl shadow-xl p-1 z-50">
      {LIFECYCLE_STEPS.map((step) => {
        const Icon = step.icon;
        const isCurrent = step.status === incident.status;
        const isNext =
          step.status === nextStatus &&
          !(needsAck && step.status === "investigating");
        return (
          <button
            key={step.status}
            type="button"
            disabled={isCurrent || isUpdatingStatus}
            onClick={() => handleSelectOption(step.status)}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:cursor-default ${
              isCurrent
                ? "bg-surface-2 text-muted font-semibold"
                : isNext
                  ? "bg-accent/15 text-accent font-semibold hover:bg-accent/20"
                  : "text-fg hover:bg-surface-2"
            }`}
          >
            <span className="flex items-center gap-2">
              <Icon size={13} />
              <span>{step.label}</span>
            </span>
            {isCurrent && <Check size={12} />}
            {isNext && !isCurrent && (
              <span className="text-[11px] text-accent">siguiente</span>
            )}
          </button>
        );
      })}
    </div>
  ) : null;

  if (hasSplitPrimary) {
    return (
      <div ref={statusMenuRef} className="relative shrink-0">
        <div className="inline-flex items-stretch rounded-lg bg-accent text-accent-fg overflow-hidden">
          <AdminButton
            capability="incidents.update"
            type="button"
            disabled={isAcknowledging || isUpdatingStatus}
            onClick={needsAck ? handleQuickAcknowledge : handleContextualPrimary}
            className={`inline-flex items-center gap-1.5 ${btnPadding} bg-accent text-accent-fg font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer !min-h-0 rounded-none`}
          >
            {isAcknowledging || isUpdatingStatus ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Check size={12} />
            )}
            <span>{needsAck ? "Reconocer" : contextualLabel}</span>
          </AdminButton>

          <AdminButton
            capability="incidents.update"
            type="button"
            disabled={isUpdatingStatus}
            title="Otros estados"
            aria-label="Otros estados"
            aria-expanded={statusMenuOpen}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              setStatusMenuOpen((v) => !v);
            }}
            className="inline-flex items-center px-2 py-1.5 bg-accent text-accent-fg border-l border-accent-fg/25 hover:opacity-90 disabled:opacity-50 cursor-pointer !min-h-0 rounded-none"
          >
            <ChevronDown size={13} />
          </AdminButton>
        </div>
        {dropdownMenu}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {needsAck && (
        <AdminButton
          capability="incidents.update"
          type="button"
          disabled={isAcknowledging || isUpdatingStatus}
          onClick={handleQuickAcknowledge}
          className={`inline-flex items-center gap-1.5 ${btnPadding} rounded-lg bg-accent text-accent-fg font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer !min-h-0`}
        >
          {isAcknowledging ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <Check size={12} />
          )}
          <span>Reconocer</span>
        </AdminButton>
      )}

      <div ref={statusMenuRef} className="relative">
        <AdminButton
          capability="incidents.update"
          type="button"
          disabled={isUpdatingStatus}
          aria-label="Cambiar estado del incidente"
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            setStatusMenuOpen((v) => !v);
          }}
          className={`inline-flex items-center gap-1 ${btnPadding} rounded-lg border border-border bg-surface-2 text-fg hover:border-accent text-xs font-medium cursor-pointer !min-h-0`}
        >
          {isUpdatingStatus ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <span>Cambiar estado</span>
          )}
          <ChevronDown size={12} />
        </AdminButton>
        {dropdownMenu}
      </div>
    </div>
  );
}

export interface IncidentTerminalConfirmBarProps {
  pendingStatus: "resolved" | "closed";
  resolutionNote: string;
  onResolutionNoteChange: (val: string) => void;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function IncidentTerminalConfirmBar({
  pendingStatus,
  resolutionNote,
  onResolutionNoteChange,
  isSubmitting,
  onCancel,
  onConfirm,
}: IncidentTerminalConfirmBarProps) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/80 p-3 space-y-2 text-xs">
      <div className="font-semibold text-fg">
        {pendingStatus === "resolved"
          ? "Confirmar resolución del incidente"
          : "Confirmar cierre del incidente"}
      </div>
      <textarea
        rows={2}
        value={resolutionNote}
        onChange={(e) => onResolutionNoteChange(e.target.value)}
        placeholder="Resumen de resolución (opcional · alimenta el postmortem)..."
        className="w-full bg-surface border border-border rounded-lg px-2.5 py-1.5 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent resize-none"
      />
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1 rounded-lg border border-border bg-surface text-muted hover:text-fg text-xs font-medium cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onConfirm}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent text-accent-fg font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {isSubmitting ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <Check size={12} />
          )}
          <span>
            {pendingStatus === "resolved"
              ? "Confirmar resolución"
              : "Confirmar cierre"}
          </span>
        </button>
      </div>
    </div>
  );
}
