import { useMemo } from "react";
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
import type {
  APICheckMetricRange,
  APICheckMetrics,
} from "../../types/api_checks";

export type RangeKey = APICheckMetricRange;

export const RANGE_OPTIONS: { key: RangeKey; label: string; minDays: number }[] = [
  { key: "1h", label: "1 h", minDays: 1 / 24 },
  { key: "6h", label: "6 h", minDays: 6 / 24 },
  { key: "24h", label: "24 h", minDays: 1 },
  { key: "7d", label: "7 d", minDays: 7 },
  { key: "30d", label: "30 d", minDays: 30 },
  { key: "60d", label: "60 d", minDays: 60 },
];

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

export interface APICheckLatencyChartProps {
  metrics: APICheckMetrics | undefined;
  limitMs: number;
  range: RangeKey;
  onRangeChange: (next: RangeKey) => void;
  allowedRanges?: RangeKey[];
  retentionDays?: number;
}

export default function APICheckLatencyChart({
  metrics,
  limitMs,
  range,
  onRangeChange,
  allowedRanges,
  retentionDays,
}: APICheckLatencyChartProps) {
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
    <div className="rounded-xl border border-border/70 bg-bg/70 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-fg">Latencia p95 / p50</span>
          <span className="font-mono text-warn/80 truncate">
            Lento si supera {limitMs} ms
          </span>
        </div>

        <div
          role="group"
          aria-label="Rango de tiempo"
          className="inline-flex items-center rounded-lg border border-border/70 bg-surface/80 p-0.5 font-mono text-[10px]"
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
                    ? "text-muted/40 cursor-not-allowed"
                    : active
                      ? "bg-accent/15 text-accent font-semibold cursor-pointer"
                      : "text-muted hover:text-fg cursor-pointer"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {coverageNote && (
        <div className="text-[10px] font-mono text-muted">{coverageNote}</div>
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
                  if (
                    pt.p95 === null ||
                    dotProps.cx == null ||
                    dotProps.cy == null
                  ) {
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
        <div className="py-5 text-center text-[11px] font-mono text-muted">
          Sin mediciones de latencia en este rango.
        </div>
      )}
    </div>
  );
}
