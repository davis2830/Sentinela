import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type {
  DashboardChangeEvent,
  DashboardModuleKey,
  DashboardRange,
  DashboardSeriesBucket,
} from "../../types/dashboard";

const RANGE_LABELS: Record<DashboardRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

function formatBucketLabel(bucketSeconds: number): string {
  if (bucketSeconds < 60) return `bloques de ${bucketSeconds} s`;
  if (bucketSeconds < 3600)
    return `bloques de ${Math.round(bucketSeconds / 60)} min`;
  return `bloques de ${Math.round(bucketSeconds / 3600)} h`;
}

export function formatUtcHhMm(epochMs: number): string {
  const d = new Date(epochMs);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatUtcTick(epochMs: number, range: DashboardRange): string {
  const d = new Date(epochMs);
  if (range === "7d") {
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mo = d
      .toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" })
      .replace(/\.$/, "");
    return `${dd} ${mo}`;
  }
  return formatUtcHhMm(epochMs);
}

function formatUtcFull(epochMs: number): string {
  const d = new Date(epochMs);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mo = d
    .toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" })
    .replace(/\.$/, "");
  return `${dd} ${mo} · ${formatUtcHhMm(epochMs)} UTC`;
}

function formatNumberEs(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function percentileVal(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const k = (sorted.length - 1) * (pct / 100);
  const f = Math.floor(k);
  const c = Math.ceil(k);
  if (f === c) return sorted[f];
  return sorted[f] * (c - k) + sorted[c] * (k - f);
}

function computeRoundClockTicks(
  startMs: number,
  endMs: number,
  range: DashboardRange,
): number[] {
  if (endMs <= startMs) return [];
  const stepMs =
    range === "1h"
      ? 15 * 60_000
      : range === "6h"
        ? 60 * 60_000
        : range === "24h"
          ? 4 * 60 * 60_000
          : 24 * 60 * 60_000;

  const first = Math.ceil(startMs / stepMs) * stepMs;
  const ticks: number[] = [];
  for (let t = first; t <= endMs; t += stepMs) {
    ticks.push(t);
  }
  return ticks;
}

function niceYScale(targetMax: number): { yMax: number; ticks: number[] } {
  if (targetMax <= 0) return { yMax: 100, ticks: [0, 50, 100] };
  // Target 3-4 clean intervals so Y labels never crowd (e.g. 0, 250, 500, 750)
  const rawStep = targetMax / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm =
    norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const yMax = Math.ceil(targetMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return { yMax, ticks };
}

interface DashboardChartsProps {
  series: DashboardSeriesBucket[];
  range: DashboardRange;
  bucketSeconds: number;
  latencyLimitMs: number | null;
  activeModule: DashboardModuleKey | null;
  events: DashboardChangeEvent[];
}

export default function DashboardCharts({
  series,
  range,
  bucketSeconds,
  latencyLimitMs,
  activeModule,
  events,
}: DashboardChartsProps) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(960);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverEvent, setHoverEvent] = useState<DashboardChangeEvent | null>(
    null,
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 120) setChartWidth(w);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasAnyData = useMemo(() => series.some((b) => b.n > 0), [series]);
  const hasLatencyData = useMemo(
    () => series.some((b) => b.p50 !== null),
    [series],
  );

  // Show limit line ONLY when filtered to a single latency module
  const showLimit =
    (activeModule === "uptime" || activeModule === "api") &&
    latencyLimitMs !== null &&
    latencyLimitMs > 0;

  const scopeLabel =
    activeModule === "uptime"
      ? "Uptime y latencia"
      : activeModule === "api"
        ? "Endpoints API"
        : "Uptime y API";

  const nonTimeseriesModuleNote =
    activeModule !== null &&
    activeModule !== "uptime" &&
    activeModule !== "api";

  // Native pixel geometry matching container 100%
  const W = chartWidth;
  const PAD_L = 56;
  const PAD_R = 16;
  const PLOT_W = Math.max(100, W - PAD_L - PAD_R);

  const STATUS_H = 44;
  const STATUS_TOP = 3;
  const STATUS_BAR_H = 38;

  const LAT_H = 186;
  const LAT_TOP = 18;
  const LAT_BOT = 30;
  const LAT_PLOT_H = LAT_H - LAT_TOP - LAT_BOT;

  const count = Math.max(1, series.length);
  const bucketMs = bucketSeconds * 1000;
  const firstTs = series[0]?.ts ?? 0;
  const lastEndTs = (series[series.length - 1]?.ts ?? 0) + bucketMs;
  const spanMs = Math.max(bucketMs, lastEndTs - firstTs);

  const segW = PLOT_W / count;
  const xCenterForIdx = (i: number) => PAD_L + (i + 0.5) * segW;
  const xForEpochMs = (ms: number) =>
    PAD_L + Math.min(1, Math.max(0, (ms - firstTs) / spanMs)) * PLOT_W;

  // Clip extreme spikes so baseline p50/p95 stays readable:
  // Ceiling = 1.5 * p95(series.p95) (or latencyLimitMs * 1.15 when filtered to 1 module).
  const { yMax, ticks } = useMemo(() => {
    const p95Series = series
      .map((b) => b.p95 ?? b.p50)
      .filter((v): v is number => v !== null && v > 0);
    if (p95Series.length === 0) {
      return niceYScale(showLimit && latencyLimitMs ? latencyLimitMs : 100);
    }
    const rawMax = Math.max(...p95Series);
    const p95OfP95 = percentileVal(p95Series, 95);
    const softCap = Math.max(p95OfP95 * 1.5, 100);
    let targetMax = rawMax > softCap * 1.25 ? softCap : rawMax * 1.1;
    if (showLimit && latencyLimitMs && latencyLimitMs > targetMax) {
      targetMax = latencyLimitMs * 1.15;
    }
    return niceYScale(targetMax);
  }, [series, showLimit, latencyLimitMs]);

  const yForMsClamped = (ms: number) =>
    LAT_TOP + LAT_PLOT_H - Math.min(1, Math.max(0, ms / yMax)) * LAT_PLOT_H;

  // Map in-window state-change events to chart X positions & bucket indices
  const chartEvents = useMemo(() => {
    if (!firstTs || !lastEndTs) return [];
    return events
      .filter((ev) => ev.at >= firstTs && ev.at <= lastEndTs)
      .map((ev) => {
        const bIdx = Math.min(
          series.length - 1,
          Math.max(0, Math.floor((ev.at - firstTs) / bucketMs)),
        );
        return {
          event: ev,
          x: xForEpochMs(ev.at),
          bucketIdx: bIdx,
        };
      });
  }, [events, firstTs, lastEndTs, bucketMs, series.length, PLOT_W]);

  const eventBucketSet = useMemo(
    () => new Set(chartEvents.map((ce) => ce.bucketIdx)),
    [chartEvents],
  );

  const eventByBucket = useMemo(() => {
    const m = new Map<number, DashboardChangeEvent>();
    for (const ce of chartEvents) {
      if (!m.has(ce.bucketIdx)) m.set(ce.bucketIdx, ce.event);
    }
    return m;
  }, [chartEvents]);

  // Split latency into contiguous non-null runs so gaps cleanly break lines & band
  const latencyRuns = useMemo(() => {
    const runs: Array<Array<{ i: number; p50: number; p95: number }>> = [];
    let current: Array<{ i: number; p50: number; p95: number }> = [];
    series.forEach((b, i) => {
      if (b.p50 !== null) {
        current.push({
          i,
          p50: b.p50,
          p95: b.p95 ?? b.p50,
        });
      } else if (current.length > 0) {
        runs.push(current);
        current = [];
      }
    });
    if (current.length > 0) runs.push(current);
    return runs;
  }, [series]);

  // Identify clipped spikes (p95 or peak_ms > yMax) to render top-edge triangle markers
  const clippedSpikes = useMemo(() => {
    const spikes: Array<{
      i: number;
      peakMs: number;
      resource: string | null;
      ts: number;
    }> = [];
    series.forEach((b, i) => {
      const peakVal = b.peak_ms ?? b.p95 ?? 0;
      if (peakVal > yMax) {
        spikes.push({
          i,
          peakMs: peakVal,
          resource: b.peak_resource ?? null,
          ts: b.peak_ts ?? b.ts,
        });
      }
    });
    return spikes;
  }, [series, yMax]);

  const clippedByIdx = useMemo(() => {
    const m = new Map<number, (typeof clippedSpikes)[number]>();
    for (const s of clippedSpikes) m.set(s.i, s);
    return m;
  }, [clippedSpikes]);

  const clockTicks = useMemo(
    () => computeRoundClockTicks(firstTs, lastEndTs, range),
    [firstTs, lastEndTs, range],
  );

  const hovered = hoverIdx !== null ? series[hoverIdx] ?? null : null;
  const hoveredSpike = hoverIdx !== null ? clippedByIdx.get(hoverIdx) ?? null : null;
  const activeEvent =
    hoverEvent ?? (hoverIdx !== null ? eventByBucket.get(hoverIdx) ?? null : null);

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (series.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const idx = Math.floor((relX - PAD_L) / segW);
    if (idx >= 0 && idx < series.length) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  const eventColor = (to: string) => {
    if (to === "down") return "rgb(var(--down))";
    if (to === "degraded") return "rgb(var(--warn))";
    if (to === "healthy") return "rgb(var(--accent))";
    return "rgb(var(--nodata))";
  };

  return (
    <section
      aria-label="Estado del servicio y latencia"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden"
    >
      {/* Header + live synchronized hover readout */}
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-3 flex-wrap min-h-[40px]">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-xs font-semibold text-text-main">
            Estado y latencia
          </h2>
          <span className="text-[11px] px-1.5 py-px rounded border border-border-base bg-bg-dark text-text-muted">
            {scopeLabel}
          </span>
          <span className="text-[11px] font-mono text-text-dim">
            {RANGE_LABELS[range]} · {formatBucketLabel(bucketSeconds)} · UTC
          </span>
        </div>

        {/* Synchronized readout (only shown on hover — no filler prompt text) */}
        <div className="text-xs font-mono text-text-muted tabular-nums flex items-center gap-2.5 flex-wrap">
          {activeEvent && !hovered ? (
            <span className="inline-flex items-center gap-2 font-sans">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: eventColor(activeEvent.to) }}
              />
              <span className="font-semibold text-text-main">
                {activeEvent.resource}
              </span>
              <span className="text-text-muted">{activeEvent.label}</span>
              <span className="font-mono text-[11px] text-text-dim">
                {formatUtcHhMm(activeEvent.at)} UTC
              </span>
            </span>
          ) : hovered ? (
            <>
              <span className="text-text-main font-semibold">
                {formatUtcFull(hovered.ts)}
              </span>
              {hovered.n === 0 ? (
                hovered.gap_type === "stopped" &&
                hovered.gap_from_ts &&
                hovered.gap_to_ts ? (
                  <span className="text-muted">
                    sin mediciones de {formatUtcHhMm(hovered.gap_from_ts)} a{" "}
                    {formatUtcHhMm(hovered.gap_to_ts)} UTC
                  </span>
                ) : (
                  <span className="text-text-dim">sin datos</span>
                )
              ) : (
                <>
                  <span className="text-ok">ok {hovered.ok}</span>
                  <span className="text-warn">
                    degradado {hovered.degraded}
                  </span>
                  <span className="text-down">caído {hovered.fail}</span>
                  <span className="text-text-dim">· n = {hovered.n}</span>
                  {hovered.p50 !== null && (
                    <span className="text-text-main">
                      · p50 {Math.round(hovered.p50)} ms
                    </span>
                  )}
                  {hovered.p95 !== null && (
                    <span className="text-ok/90">
                      p95 {Math.round(hovered.p95)} ms
                    </span>
                  )}
                </>
              )}
              {hoveredSpike && (
                <span className="text-warn font-semibold">
                  · pico {formatNumberEs(hoveredSpike.peakMs)} ms
                  {hoveredSpike.resource ? ` · ${hoveredSpike.resource}` : ""} ·{" "}
                  {formatUtcHhMm(hoveredSpike.ts)} UTC
                </span>
              )}
              {activeEvent && (
                <span className="text-sky-300 font-sans">
                  · {activeEvent.resource}: {activeEvent.label}
                </span>
              )}
            </>
          ) : null}
        </div>
      </div>

      {nonTimeseriesModuleNote && (
        <div className="px-4 py-1.5 border-b border-border-base/50 bg-bg-dark/40 text-[11px] text-text-dim">
          Las series de estado y latencia muestran Uptime y Endpoints API.
        </div>
      )}

      {!hasAnyData ? (
        <div className="p-6 text-center text-xs text-text-dim">
          Sin mediciones de Uptime o API en este rango ({RANGE_LABELS[range]} ·
          UTC)
        </div>
      ) : (
        <div ref={containerRef} className="w-full px-3 pt-3 pb-2.5 space-y-3">
          {/* Chart 1: Proportional StatusBar (~40px) with complete 5-state legend */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[11px] text-text-muted">
              <span>Estado del periodo</span>
              <div className="flex items-center gap-3 flex-wrap text-[11px] text-text-dim">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-ok/80" />
                  <span>Saludable</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-warn/90" />
                  <span>Degradado</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-down/90" />
                  <span>Caído</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-nodata/20 border border-border-input/30" />
                  <span>Sin datos</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm border border-border-input/40"
                    style={{
                      backgroundImage:
                        "repeating-linear-gradient(135deg, rgb(var(--muted) / 0.35) 0 2px, transparent 2px 4px)",
                    }}
                  />
                  <span>Monitoreo detenido</span>
                </span>
              </div>
            </div>

            <svg
              width={W}
              height={STATUS_H}
              className="w-full block select-none"
              onMouseMove={handlePointerMove}
              onMouseLeave={() => {
                setHoverIdx(null);
                setHoverEvent(null);
              }}
              role="img"
              aria-label={`Barra de estado proporcional de ${scopeLabel} en ${RANGE_LABELS[range]}`}
            >
              <defs>
                <pattern
                  id="dash-stopped-hatch"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="rgb(var(--surface-2) / 0.22)" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="rgb(var(--muted) / 0.45)"
                    strokeWidth="2"
                  />
                </pattern>
                <pattern
                  id="dash-maint-hatch"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-45)"
                >
                  <rect width="6" height="6" fill="rgba(100,116,139,0.28)" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="rgba(203,213,225,0.55)"
                    strokeWidth="2"
                  />
                </pattern>
              </defs>

              {series.map((b, i) => {
                const gap = segW > 10 ? 2 : segW > 5 ? 1 : 0.5;
                const x = PAD_L + i * segW;
                const w = Math.max(1.5, segW - gap);
                const opacity = hoverIdx === null || hoverIdx === i ? 1 : 0.6;
                const hasEvent = eventBucketSet.has(i);

                if (b.n === 0) {
                  const fill =
                    b.gap_type === "stopped"
                      ? "url(#dash-stopped-hatch)"
                      : "rgba(100,116,139,0.14)";
                  return (
                    <rect
                      key={b.ts}
                      x={x}
                      y={STATUS_TOP}
                      width={w}
                      height={STATUS_BAR_H}
                      rx={2}
                      fill={fill}
                      stroke={hasEvent ? "rgba(226,232,240,0.65)" : "none"}
                      strokeWidth={hasEvent ? 1 : 0}
                      opacity={opacity}
                    />
                  );
                }

                const okSec = b.ok_sec ?? b.ok;
                const degSec = b.degraded_sec ?? b.degraded;
                const failSec = b.fail_sec ?? b.fail;
                const maintSec = b.maint_sec ?? b.maintenance;
                const totSec = Math.max(
                  0.001,
                  okSec + degSec + failSec + maintSec,
                );

                const hFail = (failSec / totSec) * STATUS_BAR_H;
                const hDeg = (degSec / totSec) * STATUS_BAR_H;
                const hMaint = (maintSec / totSec) * STATUS_BAR_H;
                const hOk = Math.max(0, STATUS_BAR_H - hFail - hDeg - hMaint);

                let curY = STATUS_TOP;
                const segments: Array<{ y: number; h: number; fill: string }> =
                  [];
                if (hFail > 0.3) {
                  segments.push({
                    y: curY,
                    h: hFail,
                    fill: "rgba(244,63,94,0.88)",
                  });
                  curY += hFail;
                }
                if (hDeg > 0.3) {
                  segments.push({
                    y: curY,
                    h: hDeg,
                    fill: "rgb(var(--warn) / 0.88)",
                  });
                  curY += hDeg;
                }
                if (hMaint > 0.3) {
                  segments.push({
                    y: curY,
                    h: hMaint,
                    fill: "url(#dash-maint-hatch)",
                  });
                  curY += hMaint;
                }
                if (hOk > 0.3) {
                  segments.push({
                    y: curY,
                    h: Math.max(0, STATUS_TOP + STATUS_BAR_H - curY),
                    fill: "rgba(16,185,129,0.78)",
                  });
                }

                return (
                  <g key={b.ts} opacity={opacity}>
                    {segments.map((seg, sIdx) => (
                      <rect
                        key={sIdx}
                        x={x}
                        y={seg.y}
                        width={w}
                        height={seg.h}
                        rx={segments.length === 1 ? 2 : 0.5}
                        fill={seg.fill}
                      />
                    ))}
                    {hasEvent && (
                      <rect
                        x={x + 0.5}
                        y={STATUS_TOP + 0.5}
                        width={Math.max(1, w - 1)}
                        height={STATUS_BAR_H - 1}
                        rx={2}
                        fill="none"
                        stroke="rgb(var(--fg) / 0.72)"
                        strokeWidth="1"
                      />
                    )}
                  </g>
                );
              })}

              {hoverIdx !== null && (
                <line
                  x1={xCenterForIdx(hoverIdx)}
                  y1={0}
                  x2={xCenterForIdx(hoverIdx)}
                  y2={STATUS_H}
                  stroke="rgb(var(--fg) / 0.75)"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
              )}
            </svg>
          </div>

          {/* Chart 2: Full-width LatencyBand p50 + shaded p95 with spike clipping + event markers */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[11px] text-text-muted">
              <span>Latencia (solo respuestas correctas)</span>
              <div className="flex items-center gap-3 text-[11px] text-text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3.5 rounded bg-ok" />
                  <span className="font-mono">p50</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-3.5 rounded-sm bg-ok/20 border-t border-dashed border-ok/70" />
                  <span className="font-mono">p95</span>
                </span>
                {clippedSpikes.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-warn">
                    <svg width="10" height="8" viewBox="0 0 10 8">
                      <polygon points="5,0 10,8 0,8" fill="rgb(var(--warn))" />
                    </svg>
                    <span>pico recortado</span>
                  </span>
                )}
              </div>
            </div>

            {!hasLatencyData ? (
              <div className="h-[150px] rounded-xl border border-dashed border-border-base/70 bg-bg-dark/30 grid place-items-center text-xs text-text-dim">
                Sin respuestas correctas para calcular latencia en este rango
              </div>
            ) : (
              <svg
                width={W}
                height={LAT_H}
                className="w-full block select-none"
                onMouseMove={handlePointerMove}
                onMouseLeave={() => {
                  setHoverIdx(null);
                  setHoverEvent(null);
                }}
                role="img"
                aria-label={`Latencia p50 y p95 de ${scopeLabel} en ${RANGE_LABELS[range]}`}
              >
                {/* Y-axis grid & clean round labels */}
                {ticks.map((t, tIdx) => {
                  const y = yForMsClamped(t);
                  const isTop = tIdx === ticks.length - 1;
                  return (
                    <g key={t}>
                      <line
                        x1={PAD_L}
                        y1={y}
                        x2={W - PAD_R}
                        y2={y}
                        stroke="rgb(var(--muted) / 0.16)"
                        strokeWidth="1"
                      />
                      <text
                        x={PAD_L - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="rgba(203,213,225,0.85)"
                        fontSize="11"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {isTop ? `${t} ms` : `${t}`}
                      </text>
                    </g>
                  );
                })}

                {/* Latency limit line (ONLY when filtered to 1 module) */}
                {showLimit && latencyLimitMs && latencyLimitMs <= yMax && (
                  <g>
                    <line
                      x1={PAD_L}
                      y1={yForMsClamped(latencyLimitMs)}
                      x2={W - PAD_R}
                      y2={yForMsClamped(latencyLimitMs)}
                      stroke="rgb(var(--warn) / 0.8)"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={W - PAD_R - 4}
                      y={Math.max(
                        LAT_TOP + 12,
                        yForMsClamped(latencyLimitMs) - 5,
                      )}
                      textAnchor="end"
                      fill="rgb(var(--warn) / 0.95)"
                      fontSize="11"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      Límite {Math.round(latencyLimitMs)} ms
                    </text>
                  </g>
                )}

                {/* Event vertical guide lines + clickable axis markers */}
                {chartEvents.map((ce) => {
                  const col = eventColor(ce.event.to);
                  return (
                    <g
                      key={ce.event.id}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoverEvent(ce.event)}
                      onMouseLeave={() => setHoverEvent(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(ce.event.link);
                      }}
                    >
                      <line
                        x1={ce.x}
                        y1={LAT_TOP}
                        x2={ce.x}
                        y2={LAT_H - LAT_BOT}
                        stroke={col}
                        strokeOpacity="0.32"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={ce.x}
                        cy={LAT_H - LAT_BOT}
                        r="4"
                        fill={col}
                        stroke="rgb(var(--bg))"
                        strokeWidth="1.2"
                      >
                        <title>
                          {`${ce.event.resource} · ${ce.event.label} (${formatUtcHhMm(ce.event.at)} UTC)`}
                        </title>
                      </circle>
                    </g>
                  );
                })}

                {/* Contiguous p50..p95 shaded bands + p50 line + p95 upper stroke (clamped to yMax) */}
                {latencyRuns.map((run, rIdx) => {
                  if (run.length === 1) {
                    const pt = run[0];
                    const cx = xCenterForIdx(pt.i);
                    return (
                      <g key={rIdx}>
                        <line
                          x1={cx}
                          y1={yForMsClamped(pt.p50)}
                          x2={cx}
                          y2={yForMsClamped(pt.p95)}
                          stroke="rgb(var(--accent) / 0.5)"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <circle
                          cx={cx}
                          cy={yForMsClamped(pt.p50)}
                          r="3"
                          fill="rgb(var(--accent))"
                        />
                      </g>
                    );
                  }

                  const topPts = run
                    .map(
                      (p) =>
                        `${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p95).toFixed(1)}`,
                    )
                    .join(" ");
                  const botPtsReversed = [...run]
                    .reverse()
                    .map(
                      (p) =>
                        `${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p50).toFixed(1)}`,
                    )
                    .join(" ");
                  const p50Path = run
                    .map(
                      (p, k) =>
                        `${k === 0 ? "M" : "L"}${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p50).toFixed(1)}`,
                    )
                    .join(" ");
                  const p95Path = run
                    .map(
                      (p, k) =>
                        `${k === 0 ? "M" : "L"}${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p95).toFixed(1)}`,
                    )
                    .join(" ");

                  return (
                    <g key={rIdx}>
                      <polygon
                        points={`${topPts} ${botPtsReversed}`}
                        fill="rgb(var(--accent) / 0.18)"
                      />
                      <path
                        d={p95Path}
                        fill="none"
                        stroke="rgb(var(--accent) / 0.58)"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                      <path
                        d={p50Path}
                        fill="none"
                        stroke="rgb(var(--accent))"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}

                {/* Clipped spike triangles at top edge with exact peak tooltip */}
                {clippedSpikes.map((sp) => {
                  const cx = xCenterForIdx(sp.i);
                  const tipY = LAT_TOP - 8;
                  const baseY = LAT_TOP;
                  return (
                    <g key={`spike:${sp.i}`}>
                      <polygon
                        points={`${cx},${tipY} ${cx + 5},${baseY} ${cx - 5},${baseY}`}
                        fill="rgb(var(--warn))"
                        stroke="rgb(var(--bg))"
                        strokeWidth="0.8"
                      >
                        <title>
                          {`pico ${formatNumberEs(sp.peakMs)} ms${sp.resource ? ` · ${sp.resource}` : ""} · ${formatUtcHhMm(sp.ts)} UTC`}
                        </title>
                      </polygon>
                    </g>
                  );
                })}

                {/* Synchronized hover cursor + active points */}
                {hoverIdx !== null && (
                  <g>
                    <line
                      x1={xCenterForIdx(hoverIdx)}
                      y1={LAT_TOP}
                      x2={xCenterForIdx(hoverIdx)}
                      y2={LAT_H - LAT_BOT}
                      stroke="rgb(var(--fg) / 0.75)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    {hovered && hovered.p95 !== null && (
                      <circle
                        cx={xCenterForIdx(hoverIdx)}
                        cy={yForMsClamped(hovered.p95)}
                        r="3.5"
                        fill="rgb(var(--accent))"
                        stroke="rgb(var(--bg))"
                        strokeWidth="1.2"
                      />
                    )}
                    {hovered && hovered.p50 !== null && (
                      <circle
                        cx={xCenterForIdx(hoverIdx)}
                        cy={yForMsClamped(hovered.p50)}
                        r="4"
                        fill="rgb(var(--accent))"
                        stroke="rgb(var(--bg))"
                        strokeWidth="1.2"
                      />
                    )}
                  </g>
                )}

                {/* Round UTC clock X-axis ticks */}
                {clockTicks.map((ms) => {
                  const x = xForEpochMs(ms);
                  if (x < PAD_L + 16 || x > W - PAD_R - 16) return null;
                  return (
                    <g key={ms}>
                      <line
                        x1={x}
                        y1={LAT_H - LAT_BOT}
                        x2={x}
                        y2={LAT_H - LAT_BOT + 4}
                        stroke="rgb(var(--muted) / 0.4)"
                        strokeWidth="1"
                      />
                      <text
                        x={x}
                        y={LAT_H - 9}
                        textAnchor="middle"
                        fill="rgba(203,213,225,0.88)"
                        fontSize="11"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {formatUtcTick(ms, range)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
