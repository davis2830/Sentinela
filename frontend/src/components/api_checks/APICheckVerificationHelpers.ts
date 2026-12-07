import type { APICheckResult } from "../../types/api_checks";
import { formatExactTime } from "../common/connectivity/RelativeTime";

export function formatCooldownMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function calcP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[Math.max(0, idx)]);
}

function getDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function formatDayLabel(dayKey: string): string {
  const now = new Date();
  const todayKey = getDayKey(now.toISOString());
  const yesterday = new Date(now.getTime() - 86_400_000);
  const yesterdayKey = getDayKey(yesterday.toISOString());
  if (dayKey === todayKey) return "Hoy (UTC)";
  if (dayKey === yesterdayKey) return "Ayer (UTC)";
  const [y, m, d] = dayKey.split("-");
  return `${d}/${m}/${y}`;
}

export type VerificationDisplayItem =
  | { kind: "day"; id: string; label: string }
  | { kind: "row"; id: string; result: APICheckResult }
  | {
      kind: "pass_streak";
      id: string;
      results: APICheckResult[];
      fromTime: string;
      toTime: string;
      p95Ms: number | null;
    };

export function buildVerificationDisplayItems(
  results: APICheckResult[],
  expectedStatus: number,
  showAll: boolean,
): { items: VerificationDisplayItem[]; hiddenCount: number } {
  const groups: VerificationDisplayItem[] = [];
  let idx = 0;
  let lastDayKey: string | null = null;
  const multiDay = new Set(results.map((r) => getDayKey(r.checked_at))).size > 1;

  const pushDayIfNeeded = (iso: string) => {
    if (!multiDay) return;
    const dk = getDayKey(iso);
    if (dk !== lastDayKey) {
      groups.push({
        kind: "day",
        id: `day-${dk}-${groups.length}`,
        label: formatDayLabel(dk),
      });
      lastDayKey = dk;
    }
  };

  while (idx < results.length) {
    const r = results[idx];
    const dk = getDayKey(r.checked_at);

    // Keep the 2 newest runs individual so operators always see the latest measurements
    const isRoutinePass =
      idx >= 2 &&
      r.status === "pass" &&
      r.http_status === expectedStatus &&
      !r.error_message;

    if (isRoutinePass) {
      let end = idx;
      while (
        end < results.length &&
        results[end].status === "pass" &&
        results[end].http_status === expectedStatus &&
        !results[end].error_message &&
        getDayKey(results[end].checked_at) === dk
      ) {
        end++;
      }
      const streak = results.slice(idx, end);
      if (streak.length >= 3) {
        pushDayIfNeeded(r.checked_at);
        const times = streak
          .map((x) => x.response_time_ms)
          .filter((v): v is number => v !== null && v !== undefined);
        groups.push({
          kind: "pass_streak",
          id: `streak-${streak[0].id}`,
          results: streak,
          fromTime: formatExactTime(streak[streak.length - 1].checked_at),
          toTime: formatExactTime(streak[0].checked_at),
          p95Ms: calcP95(times),
        });
        idx = end;
        continue;
      }
    }

    pushDayIfNeeded(r.checked_at);
    groups.push({ kind: "row", id: r.id, result: r });
    idx++;
  }

  if (showAll) {
    return { items: groups, hiddenCount: 0 };
  }

  const MAX_DEFAULT_ENTRIES = 10;
  let visibleEntries = 0;
  const sliced: VerificationDisplayItem[] = [];
  for (const item of groups) {
    if (item.kind === "day") {
      if (visibleEntries < MAX_DEFAULT_ENTRIES) sliced.push(item);
      continue;
    }
    if (visibleEntries < MAX_DEFAULT_ENTRIES) {
      sliced.push(item);
      visibleEntries++;
    }
  }
  const totalEntries = groups.filter((g) => g.kind !== "day").length;
  return {
    items: sliced,
    hiddenCount: Math.max(0, totalEntries - visibleEntries),
  };
}
