import React, { useId, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Activity, ChevronDown, ChevronRight, TrendingUp } from "lucide-react";
import { uptimeTone } from "../../utils/endpointPresentation";
import CheckOutcomes, { type CheckOutcomeCounts } from "./CheckOutcomes";
import type { PerformanceScope } from "./NOCExecutiveKpis";

export interface TelemetryPoint {
  timestamp?: number;
  time: string;
  uptime: number | null;
  latency: number | null;
  p95_latency?: number | null;
  checks?: number | null;
  operational_checks?: number;
  degraded_checks?: number;
  failed_checks?: number;
  requests?: number;
  checks_per_minute?: number | null;
}

interface Props {
  timeRange: "1h" | "6h" | "24h" | "7d";
  scope: PerformanceScope;
  checksPerMinute?: number | null;
  historicalData?: TelemetryPoint[];
  isLoading?: boolean;
  isError?: boolean;
  outcomes?: CheckOutcomeCounts;
}

const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const number = (value: number) =>
  value.toLocaleString("es", {
    maximumFractionDigits: value > 0 && value < 0.01 ? 6 : 1,
  });

const colors = {
  latency: "rgb(var(--accent))",
  volume: "rgb(var(--nodata))",
  grid: "rgb(var(--border) / 0.6)",
  text: "rgb(var(--muted))",
};

function NOCPerformanceSection({
  timeRange,
  scope,
  checksPerMinute,
  historicalData,
  isLoading,
  isError,
  outcomes,
}: Props) {
  const id = useId().replace(/:/g, "");
  const [userExpandedTelemetry, setUserExpandedTelemetry] = useState<
    boolean | null
  >(null);

  const points = useMemo(
    () =>
      (historicalData || []).map((point, index) => {
        const checks = finite(point.checks) ?? finite(point.requests);
        const timestamp = finite(point.timestamp);
        const date = timestamp == null ? null : new Date(timestamp);
        const validDate = date && Number.isFinite(date.getTime());
        const p95 =
          checks === 0
            ? null
            : finite(point.p95_latency) ?? finite(point.latency);
        return {
          ...point,
          checks,
          sampleAt: timestamp ?? index,
          uptime: checks === 0 ? null : finite(point.uptime),
          latency: p95,
          checks_per_minute: finite(point.checks_per_minute),
          fullDate: validDate
            ? date.toLocaleString("es", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })
            : point.time,
        };
      }),
    [historicalData],
  );

  const populatedCount = points.filter(
    (point) =>
      (point.checks ?? 0) > 0 || point.uptime != null || point.latency != null,
  ).length;
  const hasGaps = points.length > 1 && populatedCount < points.length;
  const telemetryOpen =
    userExpandedTelemetry !== null ? userExpandedTelemetry : hasGaps;

  const hasData = populatedCount > 0;
  const hasRate = points.some((point) => point.checks_per_minute != null);
  const rate = finite(checksPerMinute);
  const maxLatency = Math.max(0, ...points.map((point) => point.latency ?? 0));
  const latencyCeiling = Math.max(
    100,
    Math.ceil((maxLatency * 1.15) / 100) * 100,
  );
  const samples = points.map((point) => point.sampleAt);
  const first = samples.length ? Math.min(...samples) : 0;
  const last = samples.length ? Math.max(...samples) : 0;
  const hasTimestamps = points.some((point) => point.timestamp != null);
  const padding = hasTimestamps ? 60000 : 1;
  const timeDomain: [number, number] =
    first === last ? [first - padding, last + padding] : [first, last];

  const timeAxis = {
    dataKey: "sampleAt",
    type: "number" as const,
    scale: "time" as const,
    domain: timeDomain,
    ticks:
      first === last
        ? [first]
        : hasTimestamps
          ? Array.from(
              { length: 5 },
              (_, index) =>
                timeDomain[0] + ((timeDomain[1] - timeDomain[0]) * index) / 4,
            )
          : undefined,
    padding: { left: 10, right: 10 },
    tickFormatter: (sample: number) => {
      if (!hasTimestamps)
        return points.find((point) => point.sampleAt === sample)?.time || "";
      return new Date(sample).toLocaleString(
        "es",
        timeRange === "7d"
          ? { day: "2-digit", month: "2-digit", hour: "2-digit" }
          : { hour: "2-digit", minute: "2-digit" },
      );
    },
  };

  const scopeLabel =
    scope === "all"
      ? "Uptime + API"
      : scope === "monitoring"
        ? "Uptime"
        : "Endpoints API";

  const tooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: readonly { payload?: unknown }[];
  }) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as (typeof points)[number];
    if (!point) return null;
    return (
      <div
        className="rounded-xl border border-border-accent bg-bg-dark p-3 text-xs shadow-xl"
        data-testid="performance-tooltip"
      >
        <p className="mb-1.5 font-semibold text-text-main">{point.fullDate}</p>
        <dl className="space-y-1 tabular-nums">
          <div className="flex gap-4 justify-between">
            <dt className="text-text-muted">Latencia p95</dt>
            <dd className="text-text-main font-medium">
              {point.latency == null ? "Sin medición" : `${number(point.latency)} ms`}
            </dd>
          </div>
          <div className="flex gap-4 justify-between">
            <dt className="text-text-muted">Disponibilidad</dt>
            <dd className="ui-tone" data-tone={uptimeTone(point.uptime)}>
              {point.uptime == null ? "Sin medición" : `${number(point.uptime)}%`}
            </dd>
          </div>
          {point.operational_checks != null &&
            point.degraded_checks != null &&
            point.failed_checks != null && (
              <div className="flex flex-wrap gap-2 pt-0.5 text-[11px]">
                <span className="text-ok">
                  {point.operational_checks} saludables
                </span>
                <span className="text-warn">
                  {point.degraded_checks} degradadas
                </span>
                <span className="text-down">
                  {point.failed_checks} fallidas
                </span>
              </div>
            )}
          <div className="flex gap-4 justify-between text-[11px] pt-0.5 border-t border-border-base/50">
            <dt className="text-text-dim">Ritmo</dt>
            <dd className="text-text-muted">
              {point.checks_per_minute == null
                ? "—"
                : `${number(point.checks_per_minute)}/min`}
            </dd>
          </div>
        </dl>
      </div>
    );
  };

  const axis = { stroke: colors.text, fontSize: 11, tickLine: false, axisLine: false };
  const margin = { top: 6, right: 10, left: 0, bottom: 4 };

  return (
    <section
      className="min-w-0 bg-bg-card border border-border-base rounded-2xl p-4 sm:p-5 space-y-3"
      data-testid="dashboard-performance"
      aria-label="Tendencias"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text-main">
          <TrendingUp size={15} className="text-accent-green" />
          <span>Tendencias · {timeRange}</span>
        </h3>
        <span className="text-[11px] font-mono text-text-dim">
          {scopeLabel} · {populatedCount}/{points.length} intervalos con datos
        </span>
      </header>

      {isLoading ? (
        <div
          role="status"
          aria-label="Cargando tendencias..."
          className="h-44 space-y-3 animate-pulse rounded-xl bg-surface-2/40 p-4"
        >
          <div className="h-3.5 w-32 rounded bg-surface-2" />
          <div className="h-28 bg-surface-2/80 rounded-lg" />
          <span className="sr-only">Cargando tendencias...</span>
        </div>
      ) : isError || !hasData ? (
        <div
          role="status"
          className="py-10 flex flex-col items-center justify-center gap-2 text-center px-4"
        >
          <Activity className="text-text-dim" size={24} />
          <p className="text-xs font-semibold text-text-main">
            {isError
              ? "Telemetría no disponible"
              : "Sin comprobaciones en este período"}
          </p>
          <p className="max-w-md text-[11px] text-text-muted">
            {isError
              ? "No pudimos consultar las mediciones. Actualiza para reintentar."
              : "Las gráficas aparecerán al registrarse comprobaciones. Los intervalos vacíos no se interpolan."}
          </p>
        </div>
      ) : (
        <>
          {/* 1. Outcome distribution bar */}
          <CheckOutcomes counts={outcomes} period={timeRange} />

          {/* 2. Latency p95 chart (successful responses only) */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-text-main">
                Latencia p95 · ms
              </span>
              <span className="text-[11px] text-text-dim">
                Solo respuestas correctas · los huecos no se interpolan
              </span>
            </div>
            <div
              className="h-28 w-full"
              role="img"
              aria-label="Latencia p95 histórica en milisegundos"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={points} syncId={id} margin={margin}>
                  <defs>
                    <linearGradient
                      id={`${id}-latency`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={colors.latency}
                        stopOpacity={0.22}
                      />
                      <stop
                        offset="100%"
                        stopColor={colors.latency}
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke={colors.grid}
                    strokeDasharray="3 5"
                    opacity={0.5}
                  />
                  <XAxis
                    {...axis}
                    {...timeAxis}
                    minTickGap={36}
                    interval="preserveStartEnd"
                    height={20}
                  />
                  <YAxis
                    {...axis}
                    width={46}
                    domain={[0, latencyCeiling]}
                    tickCount={4}
                    tickFormatter={number}
                  />
                  <Tooltip
                    content={tooltip}
                    cursor={{ stroke: colors.text, strokeDasharray: "3 3" }}
                  />
                  <Area
                    type="linear"
                    dataKey="latency"
                    stroke={colors.latency}
                    strokeWidth={1.8}
                    fill={`url(#${id}-latency)`}
                    dot={{ r: 2, fill: colors.latency, strokeWidth: 0 }}
                    activeDot={{ r: 4 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 3. Compact ~40px collapsible execution telemetry strip (auto-opens on worker gaps) */}
          <div className="rounded-xl border border-border-base/60 bg-bg-dark/40 overflow-hidden">
            <button
              type="button"
              aria-expanded={telemetryOpen}
              onClick={() => setUserExpandedTelemetry(!telemetryOpen)}
              className="w-full h-10 px-3 flex items-center justify-between gap-2 text-xs text-text-muted hover:text-text-main transition-colors cursor-pointer !min-h-0"
            >
              <span className="flex items-center gap-2 min-w-0">
                {telemetryOpen ? (
                  <ChevronDown size={13} className="shrink-0" />
                ) : (
                  <ChevronRight size={13} className="shrink-0" />
                )}
                <span className="font-medium text-text-main">
                  Ejecución del monitoreo
                </span>
                {hasGaps && (
                  <span className="rounded-full bg-warn/15 border border-warn/35 px-2 py-0.5 text-[10px] font-medium text-warn">
                    {points.length - populatedCount} intervalos sin datos
                  </span>
                )}
              </span>
              <span className="font-mono text-[11px] text-text-dim shrink-0 tabular-nums">
                {rate == null ? "—" : `${number(rate)} comp./min`}
              </span>
            </button>

            {telemetryOpen && hasRate && (
              <div
                className="h-16 w-full px-2 pb-2"
                role="img"
                aria-label="Ritmo de comprobaciones por minuto"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={points} syncId={id} margin={margin}>
                    <CartesianGrid
                      vertical={false}
                      stroke={colors.grid}
                      strokeDasharray="3 5"
                      opacity={0.4}
                    />
                    <XAxis {...timeAxis} hide />
                    <YAxis
                      {...axis}
                      width={46}
                      tickCount={2}
                      domain={[0, "auto"]}
                      tickFormatter={number}
                    />
                    <Tooltip
                      content={tooltip}
                      cursor={{ fill: "rgb(var(--muted) / 0.12)" }}
                    />
                    <Bar
                      dataKey="checks_per_minute"
                      fill={colors.volume}
                      radius={[2, 2, 0, 0]}
                      maxBarSize={14}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default React.memo(NOCPerformanceSection);
