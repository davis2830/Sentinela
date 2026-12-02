import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  HelpCircle,
  PauseCircle,
  XCircle,
} from "lucide-react";

export type StatusTone = "success" | "warning" | "danger" | "neutral" | "muted";
export type StatusIconShape =
  | "check"
  | "alert"
  | "error"
  | "clock"
  | "pause"
  | "revoked"
  | "unknown";

const TONE_CLASSES: Record<StatusTone, string> = {
  success: "bg-ok/10 text-ok border-ok/30",
  warning: "bg-warn/10 text-warn border-warn/30",
  danger: "bg-down/15 text-down border-down/40",
  neutral: "bg-surface-2/80 text-muted border-border",
  muted: "bg-surface-2/50 text-muted border-border/70",
};

export function StatusShapeIcon({
  shape,
  size = 13,
  className = "",
  label,
}: {
  shape: StatusIconShape;
  size?: number;
  className?: string;
  label?: string;
}) {
  switch (shape) {
    case "check":
      return (
        <CheckCircle2
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    case "alert":
      return (
        <AlertTriangle
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    case "error":
      return (
        <XCircle
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    case "clock":
      return (
        <Clock
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    case "pause":
      return (
        <PauseCircle
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    case "revoked":
      return (
        <Ban
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
    default:
      return (
        <HelpCircle
          size={size}
          className={`shrink-0 ${className}`}
          aria-label={label}
        />
      );
  }
}

export default function StatusPill({
  label,
  tone,
  shape,
  title,
  size = "sm",
}: {
  label: string;
  tone: StatusTone;
  shape: StatusIconShape;
  title?: string;
  size?: "xs" | "sm";
}) {
  return (
    <span
      title={title || label}
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap shrink-0 ${
        size === "xs" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
      } ${TONE_CLASSES[tone]}`}
    >
      <StatusShapeIcon shape={shape} size={size === "xs" ? 11 : 12} />
      <span>{label}</span>
    </span>
  );
}
