import { useEffect, useState } from "react";
import { useAuthStore } from "../../../store/authStore";

/** Resolve effective IANA timezone: user preference -> organization -> browser -> UTC. */
export function resolveUserTimeZone(): string {
  try {
    const user = useAuthStore.getState().user;
    const candidate =
      (user?.timezone && user.timezone.trim()) ||
      (user?.organization?.timezone && user.organization.timezone.trim()) ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "UTC";
    // Validate IANA identifier before formatting
    new Intl.DateTimeFormat("es-ES", { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

/**
 * Format an ISO timestamp in the user's preferred timezone (no seconds, unambiguous month):
 * e.g. "2 dic 2026, 21:59 GMT-6" (or "UTC" if user selected UTC).
 */
export function formatUserDateTime(
  value: string | null | undefined,
  explicitTz?: string,
  options?: { includeYear?: boolean },
): string {
  if (!value) return "Sin registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  const tz = explicitTz || resolveUserTimeZone();
  const isCurrentYear = date.getFullYear() === new Date().getFullYear();
  const showYear = options?.includeYear ?? !isCurrentYear;
  try {
    const formatted = new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "short",
      ...(showYear ? { year: "numeric" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
      timeZoneName: "short",
    }).format(date);
    return formatted.replace(/\.$/, "");
  } catch {
    return formatUtcDateTime(value);
  }
}

/** Short time only in user's timezone: e.g. "21:59 GMT-6". */
export function formatUserTime(
  value: string | null | undefined,
  explicitTz?: string,
): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const tz = explicitTz || resolveUserTimeZone();
  try {
    return new Intl.DateTimeFormat("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
      timeZoneName: "short",
    }).format(date);
  } catch {
    return formatExactTime(value);
  }
}

/** Canonical UTC reference ("2 dic 2026, 03:59 UTC") for tooltips / log correlation. */
export function formatUtcDateTime(value: string | null | undefined): string {
  if (!value) return "Sin registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  const core = new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
  return `${core} UTC`;
}

/** Exact date tooltip showing user timezone + UTC reference when different. */
export function formatExactDate(value: string | null | undefined): string {
  if (!value) return "Sin registro";
  const tz = resolveUserTimeZone();
  const local = formatUserDateTime(value, tz, { includeYear: true });
  if (tz.toUpperCase() === "UTC" || tz === "Etc/UTC") {
    return local;
  }
  return `${local} · ${formatUtcDateTime(value)}`;
}

export function formatExactTime(value: string | null | undefined): string {
  if (!value) return "Sin registro";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  return `${date.toLocaleTimeString("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })} UTC`;
}

export function formatRelativeAgo(
  value: string | null | undefined,
  emptyLabel = "Sin señal",
): string {
  if (!value) return emptyLabel;
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return emptyLabel;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `hace ${Math.max(1, diffSec)} s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `hace ${diffDays} d`;
}

export default function RelativeTime({
  value,
  emptyLabel = "Sin señal",
  prefix = "",
  className = "",
}: {
  value: string | null | undefined;
  emptyLabel?: string;
  prefix?: string;
  className?: string;
}) {
  const userTz = useAuthStore(
    (s) => s.user?.timezone || s.user?.organization?.timezone || "",
  );
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!value) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 10000);
    return () => window.clearInterval(id);
  }, [value]);

  const relative = formatRelativeAgo(value, emptyLabel);
  const exact = value ? formatExactDate(value) : emptyLabel;
  void userTz;

  const usesCustomSans = className.includes("font-sans");
  const baseFontClass = usesCustomSans ? "" : "font-mono ";

  if (!value) {
    return (
      <span className={`${baseFontClass}${className}`.trim()} title={emptyLabel}>
        {emptyLabel}
      </span>
    );
  }

  return (
    <time
      dateTime={value}
      title={exact}
      className={`${baseFontClass}${className}`.trim()}
    >
      {prefix ? `${prefix} ${relative}` : relative}
    </time>
  );
}
