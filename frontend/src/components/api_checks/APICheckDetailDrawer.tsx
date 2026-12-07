import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Terminal,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useCapability } from "../../hooks/useCapability";
import { useConnectivityRefresh } from "../../hooks/useConnectivityRefresh";
import { api } from "../../services/api";
import type {
  APICheckMetricRange,
  APICheckMetrics,
  APICheckResult,
  APICheckTarget,
} from "../../types/api_checks";
import AdminButton from "../common/AdminButton";
import RelativeTime, {
  formatExactTime,
} from "../common/connectivity/RelativeTime";
import ResourceDetailDrawer from "../common/connectivity/ResourceDetailDrawer";
import { formatContractTypeSpec } from "./contractSchema";
import {
  API_STATE_META,
  buildSafeCurl,
  formatAlertFailureProgress,
  formatApiInterval,
  formatResultStatusEs,
  getAPICheckAgeMinutes,
  getAPICheckHealthState,
  getAPICheckRawState,
  getApiFailureReason,
  getLatencyOwnColor,
  getMethodBadgeClass,
  isAPICheckStale,
  stripProtocol,
} from "./useAPIChecks";

export interface APICheckDetailDrawerProps {
  target: APICheckTarget | null;
  targets: APICheckTarget[];
  onSelectTarget: (target: APICheckTarget) => void;
  onClose: () => void;
  onScan: (id: string) => Promise<unknown>;
  isScanning: boolean;
  onEdit: (target: APICheckTarget) => void;
  onDelete: (target: APICheckTarget) => void;
}

type RangeKey = APICheckMetricRange;

const RANGE_OPTIONS: { key: RangeKey; label: string; minDays: number }[] = [
  { key: "1h", label: "1 h", minDays: 1 / 24 },
  { key: "6h", label: "6 h", minDays: 6 / 24 },
  { key: "24h", label: "24 h", minDays: 1 },
  { key: "7d", label: "7 d", minDays: 7 },
  { key: "30d", label: "30 d", minDays: 30 },
  { key: "60d", label: "60 d", minDays: 60 },
];

function formatCooldownMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function calcP95(values: number[]): number | null {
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

type VerificationDisplayItem =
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

function buildVerificationDisplayItems(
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
      groups.push({ kind: "day", id: `day-${dk}-${groups.length}`, label: formatDayLabel(dk) });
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

  // Cap default view to 10 interactive entries (ignoring day headers)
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

interface LatencyChartPoint {
  id: string;
  time: string;
  fullTime: string;
  p95: number | null;
  p50: number | null;
  max: number | null;
  ok: number;
  degraded: number;
  fail: number;
  n: number;
}

function formatSpanEs(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH > 0 ? `${days} d ${remH} h` : `${days} d`;
}

function formatUtcTick(iso: string, range: RangeKey): string {
  const dt = new Date(iso);
  if (range === "1h" || range === "6h" || range === "24h") {
    return dt.toLocaleTimeString("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    });
  }
  return dt.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  });
}

function formatUtcFull(iso: string): string {
  const dt = new Date(iso);
  return `${dt.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })} UTC`;
}

function LatencyThresholdChart({
  metrics,
  limitMs,
  range,
  onRangeChange,
  allowedRanges,
  retentionDays,
}: {
  metrics: APICheckMetrics | undefined;
  limitMs: number;
  range: RangeKey;
  onRangeChange: (next: RangeKey) => void;
  allowedRanges?: RangeKey[];
  retentionDays?: number;
}) {
  const { data, coverageNote, hasAnySample } = useMemo(() => {
    const series = metrics?.series || [];
    if (series.length === 0) {
      return {
        data: [] as LatencyChartPoint[],
        coverageNote: null as string | null,
        hasAnySample: false,
      };
    }

    const requestedHours: Record<RangeKey, number> = {
      "1h": 1,
      "6h": 6,
      "24h": 24,
      "7d": 168,
      "30d": 720,
      "60d": 1440,
      "90d": 2160,
    };

    let note: string | null = null;
    if (metrics?.first_sample_at && metrics?.last_sample_at) {
      const firstMs = Date.parse(metrics.first_sample_at);
      const lastMs = Date.parse(metrics.last_sample_at);
      const spanMs = Math.max(0, lastMs - firstMs);
      const spanHours = spanMs / 3_600_000;
      if (spanHours < requestedHours[range] * 0.75) {
        const startLabel = formatUtcFull(metrics.first_sample_at);
        note =
          metrics.total_checks === 1
            ? `Solo 1 medición registrada (${startLabel})`
            : `Datos reales desde ${startLabel} (${formatSpanEs(spanMs)} disponibles · ${metrics.total_checks} checks)`;
      }
    }

    const points: LatencyChartPoint[] = series.map((pt) => ({
      id: pt.ts,
      time: formatUtcTick(pt.ts, range),
      fullTime: formatUtcFull(pt.ts),
      p95: pt.p95 !== null ? Math.round(pt.p95) : null,
      p50: pt.p50 !== null ? Math.round(pt.p50) : null,
      max: pt.max !== null ? Math.round(pt.max) : null,
      ok: pt.ok,
      degraded: pt.degraded,
      fail: pt.fail,
      n: pt.n,
    }));

    const hasSample = points.some((p) => p.p95 !== null || p.p50 !== null);
    return { data: points, coverageNote: note, hasAnySample: hasSample };
  }, [metrics, range]);

  const maxY = useMemo(() => {
    const vals = data.flatMap((d) => [d.p95 ?? 0, d.p50 ?? 0]);
    const peak = Math.max(limitMs * 1.15, ...vals, 100);
    return Math.ceil(peak / 50) * 50;
  }, [data, limitMs]);

  const seriesTone = useMemo(() => {
    const measured = data.filter((pt) => pt.n > 0);
    if (measured.length === 0) {
      return { id: "ok", color: "rgb(var(--ok))" };
    }
    const totalFails = measured.reduce((acc, pt) => acc + pt.fail, 0);
    const totalDegraded = measured.reduce((acc, pt) => acc + pt.degraded, 0);
    const latest = measured[measured.length - 1];
    if (latest.fail > 0 || totalFails >= (metrics?.total_checks || 1) / 2) {
      return { id: "down", color: "rgb(var(--down))" };
    }
    if (
      latest.degraded > 0 ||
      (latest.p95 ?? 0) > limitMs ||
      totalFails > 0 ||
      totalDegraded > 0
    ) {
      return { id: "warn", color: "rgb(var(--warn))" };
    }
    return { id: "ok", color: "rgb(var(--ok))" };
  }, [data, limitMs, metrics?.total_checks]);

  const getPointColor = (pt: LatencyChartPoint): string => {
    if (pt.fail > 0) return "rgb(var(--down))";
    if (pt.degraded > 0 || (pt.p95 ?? 0) > limitMs) {
      return "rgb(var(--warn))";
    }
    return "rgb(var(--ok))";
  };

  const gradientId = `apiLatGrad-${seriesTone.id}`;

  return (
    <div className="rounded-xl border border-border-base/70 bg-bg-dark/70 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-text-main">Latencia p95 / p50</span>
          <span className="font-mono text-warn/80 truncate">
            Lento si supera {limitMs} ms
          </span>
        </div>

        {/* Range selector: 1 h · 6 h · 24 h · 7 d · 30 d · 90 d (respects plan retention) */}
        <div
          role="group"
          aria-label="Rango de tiempo"
          className="inline-flex items-center rounded-lg border border-border-base/70 bg-bg-card/80 p-0.5 font-mono text-[10px]"
        >
          {RANGE_OPTIONS.map((opt) => {
            const active = opt.key === range;
            const exceedsPlan = Array.isArray(allowedRanges)
              ? !allowedRanges.includes(opt.key)
              : typeof retentionDays === "number" && retentionDays < opt.minDays;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={exceedsPlan}
                title={
                  exceedsPlan && typeof retentionDays === "number"
                    ? `Tu plan conserva historial por ${retentionDays} días`
                    : undefined
                }
                onClick={() => !exceedsPlan && onRangeChange(opt.key)}
                className={`px-2 py-0.5 rounded-md transition-colors !min-h-0 ${
                  exceedsPlan
                    ? "text-text-dim/40 cursor-not-allowed"
                    : active
                      ? "bg-accent-green/15 text-accent-green font-semibold cursor-pointer"
                      : "text-text-dim hover:text-text-main cursor-pointer"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {coverageNote && (
        <div className="text-[10px] font-mono text-text-dim">
          {coverageNote}
        </div>
      )}

      {hasAnySample ? (
        <div className="h-28 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor={seriesTone.color}
                    stopOpacity={0.28}
                  />
                  <stop
                    offset="95%"
                    stopColor={seriesTone.color}
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgb(var(--border) / 0.6)"
              />
              <XAxis
                dataKey="time"
                tick={{ fontSize: 10, fill: "rgb(var(--muted))" }}
                axisLine={false}
                tickLine={false}
                minTickGap={26}
              />
              <YAxis
                domain={[0, maxY]}
                tick={{ fontSize: 10, fill: "rgb(var(--muted))" }}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine
                y={limitMs}
                stroke="rgb(var(--warn))"
                strokeDasharray="4 4"
                strokeOpacity={0.7}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0].payload as LatencyChartPoint;
                  if (pt.n === 0) return null;
                  const ptToneClass =
                    pt.fail > 0
                      ? "text-down"
                      : pt.degraded > 0 || (pt.p95 ?? 0) > limitMs
                        ? "text-warn"
                        : "text-ok";
                  return (
                    <div className="rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-mono shadow-xl space-y-0.5">
                      <div className="text-muted">{pt.fullTime}</div>
                      <div className={`font-semibold ${ptToneClass}`}>
                        {pt.p95 !== null ? `p95 ${pt.p95} ms` : "Sin latencia"}
                        {pt.p50 !== null ? ` · p50 ${pt.p50} ms` : ""}
                      </div>
                      <div className="text-[10px] text-muted">
                        {pt.ok} ok · {pt.degraded} lento · {pt.fail} fallo · n = {pt.n}
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="p95"
                stroke={seriesTone.color}
                strokeWidth={1.8}
                fill={`url(#${gradientId})`}
                connectNulls={false}
                isAnimationActive={false}
                dot={(dotProps) => {
                  const pt = dotProps.payload as LatencyChartPoint;
                  if (pt.p95 === null || dotProps.cx == null || dotProps.cy == null) {
                    return <g key={pt.id} />;
                  }
                  return (
                    <circle
                      key={pt.id}
                      cx={dotProps.cx}
                      cy={dotProps.cy}
                      r={data.length > 35 ? 2 : 3}
                      fill={getPointColor(pt)}
                    />
                  );
                }}
                activeDot={(dotProps) => {
                  const pt = dotProps.payload as LatencyChartPoint;
                  if (pt.p95 === null) return <g />;
                  return (
                    <circle
                      cx={dotProps.cx}
                      cy={dotProps.cy}
                      r={4}
                      fill={getPointColor(pt)}
                      stroke="rgb(var(--bg))"
                      strokeWidth={2}
                    />
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="p50"
                stroke="rgb(var(--accent))"
                strokeWidth={1.2}
                strokeDasharray="3 3"
                fill="none"
                connectNulls={false}
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="py-5 text-center text-[11px] font-mono text-text-dim">
          Sin mediciones de latencia en este rango.
        </div>
      )}
    </div>
  );
}

export default function APICheckDetailDrawer({
  target,
  targets,
  onSelectTarget,
  onClose,
  onScan,
  isScanning,
  onEdit,
  onDelete,
}: APICheckDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<"results" | "config">("results");
  const [range, setRange] = useState<RangeKey>("24h");
  const [resultFilter, setResultFilter] = useState<"all" | "failures">("all");
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [expandedStreakIds, setExpandedStreakIds] = useState<
    Record<string, boolean>
  >({});
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const autoRefresh = useConnectivityRefresh();
  const canScan = useCapability("api_checks.scan");
  const canDelete = useCapability("api_checks.delete");

  const retrySeconds =
    target?.scan_availability?.status === "cooldown"
      ? target.scan_availability.retry_after_seconds || 0
      : 0;

  useEffect(() => {
    setCooldownLeft(retrySeconds);
  }, [retrySeconds, target?.id]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  useEffect(() => {
    setExpandedRowId(null);
    setExpandedStreakIds({});
    setShowAllRuns(false);
    setResultFilter("all");
    setMenuOpen(false);
  }, [target?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const { data: metricsData } = useQuery({
    queryKey: ["api-check-metrics", target?.id, range],
    queryFn: async () => {
      if (!target) return undefined;
      const response = await api.get(
        `api-checks/${target.id}/metrics/?range=${range}`,
      );
      return response.data?.data as APICheckMetrics;
    },
    enabled: Boolean(target),
    refetchInterval: autoRefresh.refetchInterval,
    retry: false,
  });

  const { data: results, isLoading: isLoadingResults } = useQuery({
    queryKey: ["api-check-results", target?.id, range],
    queryFn: async () => {
      if (!target) return [];
      const response = await api.get(
        `api-checks/${target.id}/results/?range=${range}&limit=100`,
      );
      return (response.data?.data || []) as APICheckResult[];
    },
    enabled: Boolean(target),
    refetchInterval: autoRefresh.refetchInterval,
  });

  const safeResults = useMemo(() => results || [], [results]);
  const effectiveRetentionDays =
    metricsData?.retention_days ??
    autoRefresh.subscription?.limits?.metrics_retention_days;
  const effectiveAllowedRanges = metricsData?.allowed_ranges;

  useEffect(() => {
    if (effectiveAllowedRanges && !effectiveAllowedRanges.includes(range)) {
      setRange("24h");
    }
  }, [effectiveAllowedRanges, range]);

  const windowLabel =
    RANGE_OPTIONS.find((r) => r.key === range)?.label || "24 h";

  // Server-side non-truncated KPIs scoped strictly to the selected time range
  const windowMetrics = useMemo(() => {
    if (metricsData) {
      return {
        total: metricsData.total_checks,
        uptimePct: metricsData.uptime_pct,
        p95Ms: metricsData.p95_ms !== null ? Math.round(metricsData.p95_ms) : null,
        failures: metricsData.failed_checks,
      };
    }
    return {
      total: 0,
      uptimePct: null as number | null,
      p95Ms: null as number | null,
      failures: 0,
    };
  }, [metricsData]);

  const filteredResults = useMemo(() => {
    if (resultFilter === "failures") {
      return safeResults.filter((r) => r.status !== "pass");
    }
    return safeResults;
  }, [safeResults, resultFilter]);

  const expectedStatusForList = target?.expected_status ?? 200;
  const { items: displayItems, hiddenCount } = useMemo(
    () =>
      buildVerificationDisplayItems(
        filteredResults,
        expectedStatusForList,
        showAllRuns,
      ),
    [filteredResults, expectedStatusForList, showAllRuns],
  );

  if (!target) return null;

  const stale = isAPICheckStale(target);
  const rawState = getAPICheckRawState(target);
  const state = getAPICheckHealthState(target);
  const meta = API_STATE_META[state];
  const failureReason = getApiFailureReason(target);
  const ageMinutes = getAPICheckAgeMinutes(target.last_checked_at);
  const consecutive = target.consecutive_failures || 0;
  const failureProgress = formatAlertFailureProgress(target);

  const currentIdx = targets.findIndex((t) => t.id === target.id);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < targets.length - 1;
  const goPrev = () => {
    if (hasPrev) onSelectTarget(targets[currentIdx - 1]);
  };
  const goNext = () => {
    if (hasNext) onSelectTarget(targets[currentIdx + 1]);
  };

  const curlCommand = buildSafeCurl(target);
  const cleanUrl = stripProtocol(target.url);
  const schemaEntries = Object.entries(target.expected_schema || {});
  const showContractCol = schemaEntries.length > 0 && target.method !== "HEAD";
  const latestResult = safeResults[0];
  const latestFailureMap = new Map(
    (latestResult?.schema_failures || target.last_schema_failures || []).map(
      (f) => [f.field, f],
    ),
  );
  const destinations = target.alert_summary?.destinations || [];
  const alertAfter = target.alert_after_failures ?? 2;

  const scanBlockedByCooldown = cooldownLeft > 0;
  const scanBlockedByStatus =
    target.scan_availability?.status === "disabled" ||
    target.scan_availability?.status === "pending" ||
    target.scan_availability?.status === "read_only" ||
    target.scan_availability?.status === "subscription_required";
  const scanDisabled =
    isScanning || scanBlockedByCooldown || scanBlockedByStatus;

  const displayedTotal =
    windowMetrics.total > 0
      ? windowMetrics.total
      : range === "24h"
        ? (target.checks_24h ?? 0)
        : 0;
  const displayedUptime =
    windowMetrics.uptimePct !== null
      ? windowMetrics.uptimePct
      : range === "24h"
        ? (target.uptime_24h ?? null)
        : null;
  const displayedP95 =
    windowMetrics.p95Ms !== null
      ? windowMetrics.p95Ms
      : range === "24h" && target.p95_latency_24h != null
        ? Math.round(target.p95_latency_24h)
        : null;
  const displayedFailures =
    windowMetrics.total > 0
      ? windowMetrics.failures
      : range === "24h"
        ? (target.failures_24h ?? 0)
        : 0;

  const p95LimitPct =
    displayedP95 !== null && target.expected_response_time_ms > 0
      ? Math.round((displayedP95 / target.expected_response_time_ms) * 100)
      : null;

  const nonPassCount = safeResults.filter((r) => r.status !== "pass").length;

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopiedCurl(true);
    } catch {
      setCopiedCurl(false);
    }
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  const renderSingleResultRow = (res: APICheckResult) => {
    const isExpanded = expandedRowId === res.id;
    const isBad = res.status !== "pass";
    const hasHttpResponse =
      res.http_status !== null && res.http_status !== undefined;
    const statusDiffers =
      hasHttpResponse && res.http_status !== target.expected_status;
    const totalContractFields = schemaEntries.length;
    const failedContractFields = res.schema_failures?.length || 0;
    const colSpanTotal = showContractCol ? 5 : 4;

    return (
      <Fragment key={res.id}>
        <tr
          onClick={() => setExpandedRowId(isExpanded ? null : res.id)}
          title="Haz clic para inspeccionar detalles de esta verificación"
          className={`cursor-pointer transition-colors ${
            isExpanded ? "bg-bg-card/80" : "hover:bg-bg-card-hover/70"
          }`}
        >
          <td className="py-2 px-2.5 text-text-muted text-[11px] whitespace-nowrap tabular-nums">
            {new Date(res.checked_at).toLocaleTimeString("es-ES", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </td>
          <td className="py-2 px-2 whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5">
              {res.status === "pass" ? (
                <CheckCircle2
                  size={13}
                  className="text-ok shrink-0"
                  aria-label="Correcto"
                />
              ) : res.status === "slow" || res.status === "rate_limited" ? (
                <AlertTriangle
                  size={13}
                  className="text-warn shrink-0"
                  aria-label={formatResultStatusEs(res.status)}
                />
              ) : (
                <XCircle
                  size={13}
                  className="text-down shrink-0"
                  aria-label={formatResultStatusEs(res.status)}
                />
              )}
              {statusDiffers && (
                <span className="text-[11px] font-mono font-semibold text-down tabular-nums">
                  {res.http_status}
                </span>
              )}
              {!statusDiffers && res.status === "slow" && (
                <span className="text-[11px] font-sans text-warn">
                  Lento
                </span>
              )}
              {!statusDiffers && res.status === "rate_limited" && (
                <span className="text-[11px] font-mono text-warn">
                  429
                </span>
              )}
            </span>
          </td>
          {!hasHttpResponse ? (
            <td
              colSpan={showContractCol ? 2 : 1}
              className="py-2 px-2 text-[11px] font-mono text-down/90 truncate max-w-[220px]"
              title={res.error_message || "Sin respuesta"}
            >
              {res.error_message || "Sin respuesta"}
            </td>
          ) : (
            <>
              <td
                className={`py-2 px-2 text-[11px] tabular-nums whitespace-nowrap ${getLatencyOwnColor(
                  res.response_time_ms,
                  target.expected_response_time_ms,
                )}`}
              >
                {res.response_time_ms !== null
                  ? `${Math.round(res.response_time_ms)} ms`
                  : "—"}
              </td>
              {showContractCol && (
                <td className="py-2 px-2 text-center whitespace-nowrap">
                  {res.schema_valid === true ? (
                    <span
                      className="inline-flex items-center justify-center text-ok"
                      title="Contrato cumplido"
                    >
                      <Check size={13} aria-label="Contrato correcto" />
                    </span>
                  ) : res.schema_valid === false ? (
                    <span
                      className="inline-flex items-center justify-center gap-0.5 text-[11px] text-down font-semibold"
                      title="Contrato incumplido"
                    >
                      {totalContractFields > 0 && failedContractFields > 0 && (
                        <span>
                          {Math.min(failedContractFields, totalContractFields)}{" "}
                          de {totalContractFields}
                        </span>
                      )}
                      <X size={12} aria-label="Contrato fallido" />
                    </span>
                  ) : (
                    <span className="text-text-dim text-[11px]">—</span>
                  )}
                </td>
              )}
            </>
          )}
          <td className="py-2 px-2 text-text-dim text-right">
            {isExpanded ? (
              <ChevronDown size={13} className="inline" />
            ) : (
              <ChevronRight
                size={13}
                className={`inline ${isBad ? "text-text-muted" : "opacity-50"}`}
              />
            )}
          </td>
        </tr>

        {isExpanded && (
          <tr className="bg-bg-card/60">
            <td colSpan={colSpanTotal} className="p-3 space-y-2.5 font-sans">
              {res.error_message && (
                <div className="text-xs text-down font-mono">
                  Error: {res.error_message}
                </div>
              )}

              {statusDiffers && (
                <div className="text-xs text-down font-mono space-y-1">
                  <div>
                    HTTP {res.http_status} ≠ esperado {target.expected_status}
                  </div>
                  {res.http_status &&
                    [301, 302, 303, 307, 308].includes(res.http_status) &&
                    (() => {
                      const locEntry = Object.entries(res.response_headers || {}).find(
                        ([k]) => k.toLowerCase() === "location",
                      );
                      if (!locEntry?.[1]) return null;
                      return (
                        <div className="text-warn break-all">
                          Redirige a: {locEntry[1]} (Sentinel no sigue redirecciones)
                        </div>
                      );
                    })()}
                </div>
              )}

              {!!res.schema_failures?.length && (
                <div className="rounded-lg border border-down/30 bg-down/10 p-2.5 space-y-1 text-[11px]">
                  <div className="font-semibold text-down">
                    Contrato incumplido:
                  </div>
                  {res.schema_failures.map((f) => (
                    <div key={f.field} className="font-mono text-text-main">
                      <span className="text-down">&quot;{f.field}&quot;</span>{" "}
                      esperado{" "}
                      <span className="text-ok">{f.expected}</span>,
                      recibido{" "}
                      <span className="text-warn">{f.received}</span>
                    </div>
                  ))}
                </div>
              )}

              {res.response_preview && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-text-muted">
                    Respuesta (enmascarada, máx. 2 KB)
                  </div>
                  <pre className="max-h-44 overflow-auto rounded-lg border border-border-base/70 bg-bg-dark p-2.5 text-[11px] font-mono text-text-muted whitespace-pre-wrap break-all">
                    {res.response_preview}
                  </pre>
                </div>
              )}

              {res.response_headers &&
                Object.keys(res.response_headers).length > 0 && (
                  <details className="text-[11px]">
                    <summary className="cursor-pointer text-text-muted hover:text-text-main select-none">
                      Cabeceras de respuesta (
                      {Object.keys(res.response_headers).length})
                    </summary>
                    <div className="mt-1.5 max-h-32 overflow-auto rounded-lg border border-border-base/60 bg-bg-dark p-2 font-mono text-[10px] space-y-0.5 text-text-dim">
                      {Object.entries(res.response_headers).map(([k, v]) => (
                        <div key={k} className="truncate">
                          <span className="text-text-muted">{k}:</span> {v}
                        </div>
                      ))}
                    </div>
                  </details>
                )}

              {!res.error_message &&
                !res.schema_failures?.length &&
                !res.response_preview &&
                res.status === "pass" && (
                  <div className="text-[11px] text-ok">
                    Verificación correcta: HTTP {res.http_status ?? target.expected_status},
                    latencia dentro del límite
                    {showContractCol ? " y contrato cumplido." : "."}
                  </div>
                )}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <ResourceDetailDrawer
      focusKey={target.id}
      ariaLabel={`Detalle del endpoint ${target.name}`}
      title={target.name}
      status={{
        label: meta.label,
        tone: meta.tone,
        shape: meta.shape,
        iconClassName: meta.textClass,
      }}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={goPrev}
      onNext={goNext}
      prevLabel="Endpoint anterior"
      nextLabel="Siguiente endpoint"
      onEscapeIntercept={() => {
        if (!menuOpen) return false;
        setMenuOpen(false);
        return true;
      }}
      onClose={onClose}
      headerExtra={
        <>
          {/* Row 2: Neutral METHOD + stripped host/path ↗ · cada X min */}
          <div className="flex items-center gap-1.5 text-xs font-mono text-text-muted min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 leading-none ${getMethodBadgeClass()}`}
            >
              {target.method}
            </span>
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-text-main hover:text-accent-green transition-colors truncate min-w-0"
              title={target.url}
            >
              <span className="truncate">{cleanUrl}</span>
              <ExternalLink size={11} className="text-text-dim shrink-0" />
            </a>
            <span aria-hidden="true" className="text-text-dim shrink-0">
              ·
            </span>
            <span className="text-text-dim shrink-0">
              {formatApiInterval(target.check_interval)}
            </span>
          </div>

          {/* Row 3: [Comprobar ahora · 2:12] [Editar] ... [⋯] */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              {canScan && (
                <button
                  type="button"
                  disabled={scanDisabled}
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.blur();
                    void onScan(target.id);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-accent-green text-accent-fg font-semibold text-xs hover:bg-accent-green/90 disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0"
                  title={
                    scanBlockedByCooldown
                      ? `Disponible en ${formatCooldownMMSS(cooldownLeft)}`
                      : "Ejecutar comprobación ahora"
                  }
                >
                  <RefreshCw
                    size={13}
                    className={isScanning ? "animate-spin" : ""}
                  />
                  <span>
                    {isScanning
                      ? "Comprobando..."
                      : scanBlockedByCooldown
                        ? `Comprobar ahora · ${formatCooldownMMSS(cooldownLeft)}`
                        : "Comprobar ahora"}
                  </span>
                </button>
              )}

              <AdminButton
                capability="api_checks.update"
                type="button"
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  onEdit(target);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border-base bg-bg-card text-text-main hover:border-accent-green/50 hover:text-accent-green text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0"
              >
                <Pencil size={12} />
                <span>Editar</span>
              </AdminButton>
            </div>

            {/* Overflow Menu (Copiar cURL, Eliminar) */}
            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  setMenuOpen((prev) => !prev);
                }}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Más acciones del endpoint"
                className="h-8 w-8 grid place-items-center rounded-full border border-border-base bg-bg-card text-text-muted hover:text-text-main hover:bg-bg-card-hover cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0 !min-w-0"
              >
                <MoreHorizontal size={15} />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-50 w-48 rounded-xl border border-border-accent/70 bg-bg-dark p-1 shadow-2xl text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleCopyCurl();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-text-main hover:bg-bg-card-hover cursor-pointer !min-h-0"
                  >
                    <Copy size={13} className="text-sky-400 shrink-0" />
                    <span>Copiar cURL</span>
                  </button>
                  {canDelete && (
                    <>
                      <div className="my-1 border-t border-border-base/70" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onDelete(target);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-down hover:bg-down/15 cursor-pointer !min-h-0"
                      >
                        <Trash2 size={13} className="shrink-0" />
                        <span>Eliminar endpoint</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Always-visible Alert Destinations / Notification Banner above tabs */}
          {destinations.length === 0 ? (
            <div className="rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-warn min-w-0">
                <Bell size={13} className="shrink-0 text-warn" />
                <span className="truncate">
                  Nadie será notificado si este endpoint falla
                </span>
              </div>
              <Link
                to="/notifications"
                className="inline-flex items-center gap-1 text-warn hover:text-warn font-semibold whitespace-nowrap shrink-0"
              >
                <span>Agregar destino</span>
                <ArrowUpRight size={12} />
              </Link>
            </div>
          ) : (
            <div className="rounded-xl border border-border-base/70 bg-bg-card/80 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-text-muted min-w-0">
                <Bell size={13} className="shrink-0 text-accent-green" />
                <span className="truncate">
                  Se avisará tras{" "}
                  <strong className="text-text-main">
                    {alertAfter} {alertAfter === 1 ? "fallo" : "fallos"}
                  </strong>{" "}
                  a {destinations.map((d) => d.name).join(", ")}
                </span>
              </div>
              <Link
                to="/notifications"
                className="text-[11px] text-text-dim hover:text-accent-green shrink-0"
              >
                Canales →
              </Link>
            </div>
          )}

          {/* Two clean tabs: Resultados | Configuración */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 rounded-xl bg-bg-card border border-border-base/70 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "results"}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                setActiveTab("results");
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0 ${
                activeTab === "results"
                  ? "bg-accent-green/15 text-accent-green font-semibold"
                  : "text-text-muted hover:text-text-main"
              }`}
            >
              Resultados
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "config"}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                setActiveTab("config");
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0 ${
                activeTab === "config"
                  ? "bg-accent-green/15 text-accent-green font-semibold"
                  : "text-text-muted hover:text-text-main"
              }`}
            >
              Configuración
            </button>
          </div>
        </>
      }
      footer={
        <span className={stale ? "text-warn font-semibold" : ""}>
          Último chequeo{" "}
          <RelativeTime
            value={target.last_checked_at}
            emptyLabel="sin ejecutar"
            className={stale ? "text-warn font-semibold" : "text-text-muted"}
          />{" "}
          · origen {target.scan_availability?.measurement?.origin || "cloud"}
        </span>
      }
    >
      {/* Unified State Strip: Failure / Stale / Healthy Operational */}
      {stale || failureReason ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            rawState === "fail" && !stale
              ? "border-down/35 bg-down/10 text-down"
              : "border-warn/35 bg-warn/10 text-warn"
          }`}
        >
          {stale && rawState !== "fail" ? (
            <Clock size={14} className="shrink-0 mt-0.5 text-warn" />
          ) : (
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 font-mono text-[11px] leading-relaxed">
            {stale ? (
              rawState === "fail" && consecutive > 0 ? (
                <>
                  Falló en las últimas{" "}
                  <span className="font-semibold">
                    {consecutive}{" "}
                    {consecutive === 1
                      ? "comprobación"
                      : "comprobaciones"}
                  </span>
                  {failureReason ? ` · ${failureReason}` : ""}
                  {ageMinutes !== null
                    ? ` · sin datos desde hace ${ageMinutes} min`
                    : ""}
                </>
              ) : (
                <>
                  Sin datos desde hace{" "}
                  <span className="font-semibold">
                    {ageMinutes ?? 0} min
                  </span>{" "}
                  (cadencia {formatApiInterval(target.check_interval)}) · último
                  resultado: {API_STATE_META[rawState].label}
                  {failureReason ? ` (${failureReason})` : ""}
                </>
              )
            ) : (
              <>
                {target.failing_since ? (
                  <>
                    Fallando desde{" "}
                    <RelativeTime
                      value={target.failing_since}
                      className="font-semibold"
                    />
                    {" · "}
                  </>
                ) : null}
                <span className="font-semibold">{failureReason}</span>
                {failureProgress ? ` · ${failureProgress.label}` : ""}
              </>
            )}
          </div>
        </div>
      ) : state === "pass" ? (
        <div className="rounded-xl border border-ok/25 bg-ok/[0.06] px-3.5 py-2 text-xs text-ok/90 flex items-center gap-2">
          <CheckCircle2 size={14} className="shrink-0 text-ok" />
          <span className="truncate">
            <strong className="font-semibold text-ok">Operativo</strong>
            {displayedTotal > 0
              ? displayedFailures === 0
                ? ` · ${displayedTotal} ${displayedTotal === 1 ? "ejecución" : "ejecuciones"} sin fallos`
                : ` · ${displayedTotal - displayedFailures} de ${displayedTotal} correctas`
              : ""}
            {target.last_checked_at ? (
              <>
                {" · última "}
                <RelativeTime
                  value={target.last_checked_at}
                  className="text-ok/80"
                />
              </>
            ) : null}
          </span>
        </div>
      ) : null}

      {/* TAB 1: RESULTADOS */}
      {activeTab === "results" && (
        <div className="space-y-4 font-sans">
          {/* 3 Real KPIs aligned with the selected window */}
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-border-base/70 bg-bg-dark/70 px-3 py-2.5">
              <div className="text-[11px] text-text-dim">Disp. {windowLabel}</div>
              <div className="text-base font-bold font-mono text-text-main mt-0.5 tabular-nums">
                {displayedUptime !== null ? `${displayedUptime}%` : "—"}
              </div>
              {displayedTotal > 0 && (
                <div className="text-[10px] text-text-dim mt-0.5 truncate">
                  sobre {displayedTotal}{" "}
                  {displayedTotal === 1 ? "ejecución" : "ejecuciones"}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border-base/70 bg-bg-dark/70 px-3 py-2.5">
              <div className="text-[11px] text-text-dim">Latencia p95</div>
              <div
                className={`text-base font-bold font-mono mt-0.5 tabular-nums ${getLatencyOwnColor(
                  displayedP95,
                  target.expected_response_time_ms,
                )}`}
              >
                {displayedP95 !== null ? `${displayedP95} ms` : "—"}
              </div>
              {p95LimitPct !== null && (
                <div className="text-[10px] text-text-dim mt-0.5 truncate font-mono">
                  {p95LimitPct}% del límite
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border-base/70 bg-bg-dark/70 px-3 py-2.5">
              <div className="text-[11px] text-text-dim">
                Fallos {windowLabel}
              </div>
              <div
                className={`text-base font-bold font-mono mt-0.5 tabular-nums ${
                  displayedFailures > 0 ? "text-down" : "text-text-main"
                }`}
              >
                {displayedTotal > 0 ? displayedFailures : "—"}
              </div>
              <div className="text-[10px] text-text-dim mt-0.5 truncate">
                {displayedTotal > 0
                  ? displayedFailures === 0
                    ? "sin incidencias"
                    : `de ${displayedTotal} checks`
                  : "sin muestras"}
              </div>
            </div>
          </div>

          {/* Interactive Latency Chart with Range Selector & Limit Line */}
          <LatencyThresholdChart
            metrics={metricsData}
            limitMs={target.expected_response_time_ms}
            range={range}
            onRangeChange={setRange}
            allowedRanges={effectiveAllowedRanges}
            retentionDays={effectiveRetentionDays}
          />

          {/* Smart Condensed Verifications Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-text-main">
                Verificaciones
              </h3>

              {/* Two-option filter: Todas · Solo fallos */}
              <div className="inline-flex items-center rounded-lg border border-border-base/70 bg-bg-dark p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setResultFilter("all")}
                  className={`px-2.5 py-0.5 rounded-md transition-colors cursor-pointer !min-h-0 ${
                    resultFilter === "all"
                      ? "bg-bg-card text-text-main font-semibold"
                      : "text-text-dim hover:text-text-main"
                  }`}
                >
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => setResultFilter("failures")}
                  className={`px-2.5 py-0.5 rounded-md transition-colors cursor-pointer !min-h-0 inline-flex items-center gap-1 ${
                    resultFilter === "failures"
                      ? "bg-bg-card text-text-main font-semibold"
                      : "text-text-dim hover:text-text-main"
                  }`}
                >
                  <span>Solo fallos</span>
                  {nonPassCount > 0 && (
                    <span className="font-mono text-[10px] text-down">
                      ({nonPassCount})
                    </span>
                  )}
                </button>
              </div>
            </div>

            {isLoadingResults ? (
              <div
                role="status"
                aria-label="Cargando historial de resultados..."
                className="rounded-xl border border-border bg-surface p-3 space-y-2 animate-pulse"
              >
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 py-1.5">
                    <div className="h-3 w-24 rounded bg-surface-2" />
                    <div className="h-4 w-16 rounded-full bg-surface-2" />
                    <div className="h-3 w-14 rounded bg-surface-2" />
                  </div>
                ))}
                <span className="sr-only">Cargando historial de resultados...</span>
              </div>
            ) : resultFilter === "failures" && filteredResults.length === 0 ? (
              <div className="rounded-xl border border-ok/25 bg-ok/[0.05] px-4 py-4 flex items-center justify-center gap-2 text-xs text-ok">
                <CheckCircle2 size={14} className="text-ok shrink-0" />
                <span>Sin fallos en las últimas {windowLabel}</span>
              </div>
            ) : displayItems.length > 0 ? (
              <div className="bg-bg-dark/80 border border-border-base rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-base text-text-dim text-[11px] bg-bg-card/80">
                      <th className="py-2 px-2.5">Hora</th>
                      <th className="py-2 px-2">Estado</th>
                      <th className="py-2 px-2">Latencia</th>
                      {showContractCol && (
                        <th className="py-2 px-2 text-center">Contrato</th>
                      )}
                      <th className="py-2 px-2 w-7" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-base/40 font-mono">
                    {displayItems.map((item) => {
                      const colSpanTotal = showContractCol ? 5 : 4;
                      if (item.kind === "day") {
                        return (
                          <tr
                            key={item.id}
                            className="bg-bg-card/50 border-y border-border-base/50"
                          >
                            <td
                              colSpan={colSpanTotal}
                              className="py-1 px-2.5 text-[10px] font-sans font-semibold text-text-dim"
                            >
                              {item.label}
                            </td>
                          </tr>
                        );
                      }

                      if (item.kind === "pass_streak") {
                        const open = Boolean(expandedStreakIds[item.id]);
                        return (
                          <Fragment key={item.id}>
                            <tr
                              onClick={() =>
                                setExpandedStreakIds((prev) => ({
                                  ...prev,
                                  [item.id]: !open,
                                }))
                              }
                              title="Haz clic para ver las ejecuciones individuales de esta racha"
                              className="cursor-pointer bg-ok/[0.04] hover:bg-ok/[0.08] transition-colors"
                            >
                              <td
                                colSpan={colSpanTotal - 1}
                                className="py-2 px-2.5 text-[11px] font-sans text-text-muted"
                              >
                                <span className="inline-flex items-center gap-1.5 flex-wrap">
                                  <CheckCircle2
                                    size={13}
                                    className="text-ok shrink-0"
                                  />
                                  <span className="font-semibold text-ok">
                                    {item.results.length} correctas
                                  </span>
                                  <span className="text-text-dim">·</span>
                                  <span className="font-mono text-text-dim">
                                    {item.fromTime} – {item.toTime}
                                  </span>
                                  {item.p95Ms !== null && (
                                    <>
                                      <span className="text-text-dim">·</span>
                                      <span className="font-mono text-text-muted">
                                        p95 {item.p95Ms} ms
                                      </span>
                                    </>
                                  )}
                                </span>
                              </td>
                              <td className="py-2 px-2 text-text-dim text-right">
                                {open ? (
                                  <ChevronDown size={13} className="inline" />
                                ) : (
                                  <ChevronRight size={13} className="inline" />
                                )}
                              </td>
                            </tr>
                            {open && item.results.map(renderSingleResultRow)}
                          </Fragment>
                        );
                      }

                      return renderSingleResultRow(item.result);
                    })}
                  </tbody>
                </table>

                {(hiddenCount > 0 || showAllRuns) && (
                  <div className="border-t border-border-base/60 bg-bg-card/50 px-3 py-2 flex items-center justify-between text-[11px]">
                    <span className="text-text-dim font-mono">
                      {showAllRuns
                        ? `Mostrando todas (${filteredResults.length})`
                        : `${filteredResults.length} ejecuciones en ${windowLabel}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllRuns((prev) => !prev)}
                      className="text-accent-green hover:underline font-semibold cursor-pointer !min-h-0"
                    >
                      {showAllRuns
                        ? "Mostrar resumen"
                        : `Ver todas (${filteredResults.length}) →`}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-bg-dark/50 border border-border-base rounded-xl p-6 text-center">
                <p className="text-text-dim text-xs">
                  Sin ejecuciones registradas en las últimas {windowLabel}.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CONFIGURACIÓN (Contrato por campo + Reglas + cURL) */}
      {activeTab === "config" && (
        <div className="space-y-4 font-sans">
          {/* Per-field Schema Contract with live status */}
          <div className="bg-bg-dark/80 border border-border-base rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-text-main flex items-center gap-1.5">
                <Code2 size={14} className="text-accent-green" />
                <span>Contrato JSON</span>
              </h4>
              {schemaEntries.length > 0 && (
                <span className="text-[11px] font-mono text-text-dim">
                  {schemaEntries.length}{" "}
                  {schemaEntries.length === 1 ? "campo" : "campos"}
                </span>
              )}
            </div>

            {target.method === "HEAD" ? (
              <p className="text-xs text-text-dim">
                No aplica para solicitudes{" "}
                <code className="font-mono text-text-muted">HEAD</code> (no
                devuelven cuerpo).
              </p>
            ) : schemaEntries.length > 0 ? (
              <div className="divide-y divide-border-base/50 rounded-lg border border-border-base/70 bg-bg-card/60">
                {schemaEntries.map(([field, expectedType]) => {
                  const failure = latestFailureMap.get(field);
                  const checked =
                    target.last_schema_valid !== null &&
                    target.last_schema_valid !== undefined;
                  const parsedType = formatContractTypeSpec(expectedType);
                  return (
                    <div
                      key={field}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-mono"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="text-text-main font-semibold truncate">
                          {field}
                        </span>
                        <span className="text-text-dim">·</span>
                        <span className="text-text-muted">
                          {parsedType.typeLabel}
                        </span>
                        {parsedType.optional && (
                          <span className="px-1.5 py-0.5 rounded bg-surface-2 text-[10px] text-text-dim font-sans">
                            opcional
                          </span>
                        )}
                        {parsedType.nullable && (
                          <span className="px-1.5 py-0.5 rounded bg-surface-2 text-[10px] text-text-dim font-sans">
                            puede ser null
                          </span>
                        )}
                      </div>
                      <div className="shrink-0">
                        {failure ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-down">
                            <XCircle size={12} />
                            <span>
                              {failure.received === "missing"
                                ? "falta"
                                : `recibido ${failure.received}`}
                            </span>
                          </span>
                        ) : checked ? (
                          <CheckCircle2
                            size={13}
                            className="text-ok"
                            aria-label="Campo válido"
                          />
                        ) : (
                          <span className="text-[11px] text-text-dim">
                            pendiente
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-text-dim">
                Sin contrato de campos configurado. Puedes agregarlo en{" "}
                <strong className="text-text-muted">Editar</strong>.
              </p>
            )}
          </div>

          {/* Static evaluation thresholds */}
          <div className="bg-bg-dark/80 border border-border-base rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex justify-between border-b border-border-base/40 pb-1.5">
              <span className="text-text-dim">Éxito si responde</span>
              <span className="font-mono font-semibold text-text-main">
                HTTP {target.expected_status}
              </span>
            </div>
            <div className="flex justify-between border-b border-border-base/40 pb-1.5">
              <span className="text-text-dim">Lento si supera</span>
              <span className="font-mono font-semibold text-text-main">
                {target.expected_response_time_ms} ms
              </span>
            </div>
            <div className="flex justify-between border-b border-border-base/40 pb-1.5">
              <span className="text-text-dim">Regla anti-ruido</span>
              <span className="font-mono font-semibold text-text-main">
                Alertar tras {alertAfter}{" "}
                {alertAfter === 1 ? "fallo seguido" : "fallos seguidos"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-dim">Estado del monitor</span>
              <span
                className={`font-semibold ${
                  target.enabled ? "text-ok" : "text-text-dim"
                }`}
              >
                {target.enabled ? "Activo" : "Pausado"}
              </span>
            </div>
          </div>

          {/* Reproducible cURL */}
          <div className="bg-bg-dark/80 border border-border-base rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-muted flex items-center gap-1.5">
                <Terminal size={14} className="text-accent-green" />
                <span>Solicitud y cURL</span>
              </span>
              <button
                type="button"
                onClick={() => void handleCopyCurl()}
                className="flex items-center gap-1 text-xs text-accent-green hover:underline font-semibold cursor-pointer !min-h-0"
              >
                {copiedCurl ? (
                  <>
                    <Check size={13} />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} />
                    <span>Copiar cURL</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 bg-bg-card border border-border-base/60 rounded-lg text-[11px] font-mono text-text-muted overflow-x-auto whitespace-pre-wrap break-all leading-relaxed">
              {curlCommand}
            </pre>
          </div>
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
