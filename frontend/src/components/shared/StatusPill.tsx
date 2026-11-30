import {
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  PauseCircle,
  Wrench,
  XCircle,
} from "lucide-react";
import RelativeTime from "../common/connectivity/RelativeTime";

export type PillState =
  | "healthy"
  | "degraded"
  | "down"
  | "no_data"
  | "paused"
  | "maintenance"
  | "unlinked"
  | "not_applicable";

const STATE_META: Record<
  PillState,
  {
    label: string;
    cls: string;
    Icon: typeof CheckCircle2;
  }
> = {
  healthy: {
    label: "Saludable",
    cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    Icon: CheckCircle2,
  },
  degraded: {
    label: "Degradado",
    cls: "border-amber-500/35 bg-amber-500/10 text-amber-300",
    Icon: AlertTriangle,
  },
  down: {
    label: "Caído",
    cls: "border-rose-500/35 bg-rose-500/10 text-rose-300",
    Icon: XCircle,
  },
  no_data: {
    label: "Sin datos",
    cls: "border-border-base bg-bg-dark/60 text-text-muted",
    Icon: MinusCircle,
  },
  paused: {
    label: "Pausado",
    cls: "border-border-base bg-bg-dark/60 text-text-dim",
    Icon: PauseCircle,
  },
  maintenance: {
    label: "Mantenimiento",
    cls: "border-slate-500/35 bg-slate-500/10 text-slate-300",
    Icon: Wrench,
  },
  unlinked: {
    label: "Sin cubrir",
    cls: "border-border-base bg-bg-dark/40 text-text-dim",
    Icon: MinusCircle,
  },
  not_applicable: {
    label: "No aplica",
    cls: "border-border-base/60 bg-bg-dark/30 text-text-dim",
    Icon: MinusCircle,
  },
};

export function normalizeSinceIso(since: number | string | null | undefined): string | null {
  if (since == null) return null;
  if (typeof since === "number") {
    return Number.isFinite(since) ? new Date(since).toISOString() : null;
  }
  return Number.isFinite(Date.parse(since)) ? since : null;
}

export default function StatusPill({
  state,
  label,
  since,
  sincePrefix = "desde",
  compact = false,
  className = "",
}: {
  state: PillState;
  label?: string;
  since?: number | string | null;
  sincePrefix?: string;
  compact?: boolean;
  className?: string;
}) {
  const meta = STATE_META[state] || STATE_META.no_data;
  const Icon = meta.Icon;
  const sinceIso = normalizeSinceIso(since);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
      } ${meta.cls} ${className}`}
    >
      <Icon size={compact ? 12 : 13} className="shrink-0" aria-hidden="true" />
      <span>{label || meta.label}</span>
      {sinceIso ? (
        <span className="opacity-85 font-normal">
          {sincePrefix === "datos desde" ? "· datos desde " : `${sincePrefix} `}
          <RelativeTime value={sinceIso} className="font-sans tabular-nums" />
        </span>
      ) : null}
    </span>
  );
}
