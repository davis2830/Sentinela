import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type {
  EndpointChartEvent,
  EndpointGap,
  EndpointRange,
  EndpointSeriesBucket,
} from "../../types/endpointOverview";
import StatusBar from "./StatusBar";

function formatUtcHhMm(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function formatUtcFull(epochMs: number): string {
  const d = new Date(epochMs);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mo = d
    .toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" })
    .replace(/\.$/, "");
  return `${dd} ${mo} · ${formatUtcHhMm(epochMs)} UTC`;
}

function formatGapUtcLabel(fromMs: number, toMs: number): string {
  const endsNearNow = Date.now() - toMs <= 180_000;
  const f = new Date(fromMs);
  const t = new Date(toMs);
  const sameDay =
    f.getUTCFullYear() === t.getUTCFullYear() &&
    f.getUTCMonth() === t.getUTCMonth() &&
    f.getUTCDate() === t.getUTCDate();
  const fStr = sameDay
    ? formatUtcHhMm(fromMs)
    : `${String(f.getUTCDate()).padStart(2, "0")}/${String(f.getUTCMonth() + 1).padStart(2, "0")} ${formatUtcHhMm(fromMs)}`;
  return endsNearNow ? `${fStr}–hoy UTC` : `${fStr}–${formatUtcHhMm(toMs)} UTC`;
}

function formatUtcTick(epochMs: number, range: EndpointRange): string {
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

function percentileVal(values: number[], pct: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const k = (sorted.length - 1) * (pct / 100);
  const f = Math.floor(k);
  const c = Math.ceil(k);
  return f === c ? sorted[f] : sorted[f] * (c - k) + sorted[c] * (k - f);
}

function computeRoundClockTicks(
  startMs: number,
  endMs: number,
  range: EndpointRange,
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

const RANGE_TITLES: Record<EndpointRange, string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

interface EventCluster {
  id: string;
  x: number;
  events: EndpointChartEvent[];
  primary: EndpointChartEvent;
}

export default function LatencyBand({
  buckets,
  gaps,
  events,
  range,
  bucketSeconds,
  latencyLimitMs,
  coverageSummary,
  compact = false,
}: {
  buckets: EndpointSeriesBucket[];
  gaps: EndpointGap[];
  events: EndpointChartEvent[];
  range: EndpointRange;
  bucketSeconds: number;
  latencyLimitMs: number | null;
  coverageSummary?: string;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(820);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverCluster, setHoverCluster] = useState<EventCluster | null>(null);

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

  const PAD_L = 56;
  const PAD_R = 16;
  const W = chartWidth;
  const PLOT_W = Math.max(100, W - PAD_L - PAD_R);

  const EVENT_LANE_H = 24;
  const LAT_TOP = EVENT_LANE_H + 8;
  const LAT_H = compact ? 164 : 224;
  const LAT_BOT = 28;
  const LAT_PLOT_H = LAT_H - LAT_TOP - LAT_BOT;

  const count = Math.max(1, buckets.length);
  const bucketMs = bucketSeconds * 1000;
  const firstTs = buckets[0]?.ts ?? 0;
  const lastEndTs = (buckets[buckets.length - 1]?.ts ?? 0) + bucketMs;
  const spanMs = Math.max(bucketMs, lastEndTs - firstTs);
  const segW = PLOT_W / count;

  const xCenterForIdx = (i: number) => PAD_L + (i + 0.5) * segW;
  const xForEpochMs = (ms: number) =>
    PAD_L + Math.min(1, Math.max(0, (ms - firstTs) / spanMs)) * PLOT_W;

  // Scale ceiling = 1.5 * p95(series.p95); threshold is NEVER forced into Y if way above p95
  const { yMax, ticks } = useMemo(() => {
    const p95Vals = buckets
      .map((b) => b.p95 ?? b.p50)
      .filter((v): v is number => v !== null && v > 0);
    if (!p95Vals.length) {
      return niceYScale(latencyLimitMs && latencyLimitMs <= 1000 ? latencyLimitMs : 200);
    }
    const rawMax = Math.max(...p95Vals);
    const p95OfP95 = percentileVal(p95Vals, 95);
    const softCap = Math.max(p95OfP95 * 1.5, 60);
    const targetMax = rawMax > softCap * 1.25 ? softCap : Math.max(rawMax * 1.2, softCap * 0.85);
    return niceYScale(targetMax);
  }, [buckets, latencyLimitMs]);

  const yForMsClamped = (ms: number) =>
    LAT_TOP + LAT_PLOT_H - Math.min(1, Math.max(0, ms / yMax)) * LAT_PLOT_H;

  const thresholdOffScale =
    latencyLimitMs !== null && latencyLimitMs > 0 && latencyLimitMs > yMax;

  const chartEvents = useMemo(() => {
    if (!firstTs || !lastEndTs) return [];
    return events
      .filter((ev) => ev.at >= firstTs && ev.at <= lastEndTs && ev.label)
      .map((ev) => {
        const bIdx = Math.min(
          buckets.length - 1,
          Math.max(0, Math.floor((ev.at - firstTs) / bucketMs)),
        );
        return { event: ev, x: xForEpochMs(ev.at), bucketIdx: bIdx };
      });
  }, [events, firstTs, lastEndTs, bucketMs, buckets.length, PLOT_W]);

  const eventClusters = useMemo<EventCluster[]>(() => {
    if (!chartEvents.length) return [];
    const sorted = [...chartEvents].sort((a, b) => a.x - b.x);
    const groups: Array<{ items: typeof chartEvents }> = [];
    for (const ce of sorted) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && ce.x - lastGroup.items[lastGroup.items.length - 1].x < 60) {
        lastGroup.items.push(ce);
      } else {
        groups.push({ items: [ce] });
      }
    }
    return groups.map((g) => {
      const avgX = g.items.reduce((acc, it) => acc + it.x, 0) / g.items.length;
      return {
        id: g.items.map((it) => it.event.id).join("|"),
        x: avgX,
        events: g.items.map((it) => it.event),
        primary: g.items[0].event,
      };
    });
  }, [chartEvents]);

  const eventByBucket = useMemo(() => {
    const m = new Map<number, EndpointChartEvent>();
    for (const ce of chartEvents) {
      if (!m.has(ce.bucketIdx)) m.set(ce.bucketIdx, ce.event);
    }
    return m;
  }, [chartEvents]);

  const latencyRuns = useMemo(() => {
    const runs: Array<Array<{ i: number; p50: number; p95: number }>> = [];
    let cur: Array<{ i: number; p50: number; p95: number }> = [];
    buckets.forEach((b, i) => {
      if (b.p50 !== null) {
        cur.push({ i, p50: b.p50, p95: b.p95 ?? b.p50 });
      } else if (cur.length > 0) {
        runs.push(cur);
        cur = [];
      }
    });
    if (cur.length > 0) runs.push(cur);
    return runs;
  }, [buckets]);

  const clippedSpikes = useMemo(() => {
    const out: Array<{ i: number; peakMs: number; ts: number }> = [];
    buckets.forEach((b, i) => {
      const peak = b.peak_ms ?? b.p95 ?? 0;
      if (peak > yMax) {
        out.push({ i, peakMs: peak, ts: b.peak_ts ?? b.ts });
      }
    });
    return out;
  }, [buckets, yMax]);

  const clippedByIdx = useMemo(() => {
    const m = new Map<number, (typeof clippedSpikes)[number]>();
    clippedSpikes.forEach((s) => m.set(s.i, s));
    return m;
  }, [clippedSpikes]);

  const clockTicks = useMemo(
    () => computeRoundClockTicks(firstTs, lastEndTs, range),
    [firstTs, lastEndTs, range],
  );

  const hasAnyLatency = useMemo(() => buckets.some((b) => b.p50 !== null), [buckets]);
  const hovered = hoverIdx !== null ? buckets[hoverIdx] ?? null : null;
  const hoveredSpike = hoverIdx !== null ? clippedByIdx.get(hoverIdx) ?? null : null;
  const activeEvents: EndpointChartEvent[] = hoverCluster
    ? hoverCluster.events
    : hoverIdx !== null && eventByBucket.has(hoverIdx)
      ? [eventByBucket.get(hoverIdx)!]
      : [];
  const activeEvent = activeEvents[0] ?? null;

  const eventColor = (to: string) => {
    if (to === "down") return "rgb(var(--down))";
    if (to === "degraded") return "rgb(var(--warn))";
    if (to === "healthy") return "rgb(var(--ok))";
    if (to === "info") return "rgb(var(--accent))";
    return "rgb(var(--muted))";
  };

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!buckets.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const idx = Math.floor((relX - PAD_L) / segW);
    if (idx >= 0 && idx < buckets.length) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  return (
    <section
      aria-label="Latencia y estado del periodo"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden"
    >
      {/* Chart header with synchronized UTC readout & threshold pill */}
      <div className="relative px-4 py-2.5 border-b border-border-base/70 min-h-[44px]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xs font-semibold text-text-main">
              Latencia (p50 / p95) · {RANGE_TITLES[range]}
            </h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span className="inline-block h-0.5 w-3 rounded bg-accent" />
              <span className="font-mono">p50</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span className="inline-block h-2.5 w-3 rounded-sm bg-accent/20 border-t border-dashed border-accent/70" />
              <span className="font-mono">p95</span>
            </span>
            {latencyLimitMs ? (
              <span className="inline-flex items-center px-1.5 py-px rounded border border-warn/35 bg-warn/15 text-[11px] font-mono text-warn">
                Umbral {latencyLimitMs.toLocaleString("en-US")} ms
                {thresholdOffScale ? " ↑" : ""}
              </span>
            ) : null}
          </div>
          {coverageSummary && (
            <p className="text-[11px] text-muted truncate">{coverageSummary}</p>
          )}
        </div>

        {(hoverCluster || hovered) && (
        <div
          className={`pointer-events-none absolute top-full z-10 mt-2 w-max max-w-[min(26rem,calc(100%-1.5rem))] rounded-lg border border-border bg-surface-2 px-3 py-2 shadow-lg text-xs font-mono text-muted tabular-nums flex items-center gap-x-2 gap-y-1 flex-wrap [overflow-wrap:anywhere] ${(hoverCluster ? hoverCluster.x > W / 2 : (hoverIdx ?? 0) >= buckets.length / 2) ? "left-3" : "right-3"}`}
        >
          {hoverCluster ? (
            <span className="inline-flex items-center gap-2 font-sans">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: eventColor(hoverCluster.primary.to) }}
              />
              <span className="font-medium text-fg">
                {hoverCluster.events.length > 1
                  ? `${hoverCluster.events.length} eventos: ${hoverCluster.events.map((e) => `${e.label} (${formatUtcHhMm(e.at)})`).join(" · ")}`
                  : hoverCluster.primary.title}
              </span>
              {hoverCluster.events.length === 1 && (
                <span className="font-mono text-[11px] text-muted">
                  {formatUtcHhMm(hoverCluster.primary.at)} UTC
                </span>
              )}
            </span>
          ) : hovered ? (
            <>
              <span className="text-fg font-semibold">
                {formatUtcFull(hovered.ts)}
              </span>
              {hovered.n === 0 ? (
                <span className="text-nodata">
                  Sin datos ·{" "}
                  {hovered.gap_from_ts && hovered.gap_to_ts
                    ? formatGapUtcLabel(hovered.gap_from_ts, hovered.gap_to_ts)
                    : "sin mediciones"}
                </span>
              ) : (
                <>
                  <span className="text-ok">ok {hovered.ok}</span>
                  {hovered.degraded > 0 && (
                    <span className="text-warn">lento {hovered.degraded}</span>
                  )}
                  {hovered.fail > 0 && (
                    <span className="text-down">fallo {hovered.fail}</span>
                  )}
                  {hovered.p50 !== null && (
                    <span className="text-fg">
                      · p50 {Math.round(hovered.p50)} ms
                    </span>
                  )}
                  {hovered.p95 !== null && (
                    <span className="text-accent">
                      p95 {Math.round(hovered.p95)} ms
                    </span>
                  )}
                </>
              )}
              {hoveredSpike && (
                <span className="text-warn font-semibold">
                  · pico {Math.round(hoveredSpike.peakMs).toLocaleString("en-US")} ms ·{" "}
                  {formatUtcHhMm(hoveredSpike.ts)} UTC
                </span>
              )}
              {activeEvent && (
                <span className="basis-full border-t border-border/70 pt-1 font-sans text-accent">
                  {activeEvent.title}
                </span>
              )}
            </>
          ) : null}
        </div>
        )}
      </div>

      <div ref={containerRef} className="w-full px-3 pt-3 pb-3 space-y-3">
        {!hasAnyLatency && !gaps.length ? (
          <div className="h-[180px] rounded-xl border border-dashed border-border bg-surface-2/40 grid place-items-center text-xs text-muted">
            Sin mediciones de latencia en este rango ({range} · UTC)
          </div>
        ) : (
          <svg
            width={W}
            height={LAT_H}
            className="w-full block select-none"
            onMouseMove={handlePointerMove}
            onMouseLeave={() => {
              setHoverIdx(null);
              setHoverCluster(null);
            }}
            role="img"
            aria-label={`Gráfica de latencia p50 y p95 en ${range}`}
          >
            <defs>
              <pattern
                id="latency-gap-hatch"
                width="8"
                height="8"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="8" height="8" style={{ fill: "rgb(var(--surface-2) / 0.45)" }} />
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="8"
                  style={{ stroke: "rgb(var(--border))" }}
                  strokeWidth="1.5"
                />
              </pattern>
            </defs>

            {/* Hatched gap spans so empty hours NEVER appear blank */}
            {gaps.map((g, gIdx) => {
              const gx1 = xForEpochMs(g.from);
              const gx2 = Math.max(gx1 + 2, xForEpochMs(g.to));
              return (
                <rect
                  key={`${g.from}-${gIdx}`}
                  x={gx1}
                  y={LAT_TOP}
                  width={gx2 - gx1}
                  height={LAT_PLOT_H}
                  fill="url(#latency-gap-hatch)"
                >
                  <title>{`Sin datos · ${formatGapUtcLabel(g.from, g.to)}`}</title>
                </rect>
              );
            })}

            {/* Horizontal Y grid & round ticks */}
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
                    style={{ stroke: "rgb(var(--border) / 0.6)" }}
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 8}
                    y={y + 4}
                    textAnchor="end"
                    style={{ fill: "rgb(var(--muted))" }}
                    fontSize="11"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {isTop ? `${t} ms` : `${t}`}
                  </text>
                </g>
              );
            })}

            {/* Threshold line when inside Y scale (label lives solely in header chip) */}
            {!thresholdOffScale && latencyLimitMs && latencyLimitMs > 0 && (
              <line
                x1={PAD_L}
                y1={yForMsClamped(latencyLimitMs)}
                x2={W - PAD_R}
                y2={yForMsClamped(latencyLimitMs)}
                style={{ stroke: "rgb(var(--warn) / 0.8)" }}
                strokeWidth="1"
                strokeDasharray="4 4"
              />
            )}

            {/* Top boundary line separating 24 px event lane from plot */}
            <line
              x1={PAD_L}
              y1={LAT_TOP}
              x2={W - PAD_R}
              y2={LAT_TOP}
              style={{
                stroke:
                  thresholdOffScale && latencyLimitMs
                    ? "rgb(var(--warn) / 0.45)"
                    : "rgb(var(--border) / 0.6)",
              }}
              strokeWidth="1"
              strokeDasharray={thresholdOffScale && latencyLimitMs ? "3 3" : undefined}
            />

            {/* Vertical dashed lines for individual events; zero inline overlapping text */}
            {chartEvents.map((ce) => {
              const col = eventColor(ce.event.to);
              return (
                <line
                  key={`line-${ce.event.id}`}
                  x1={ce.x}
                  y1={LAT_TOP}
                  x2={ce.x}
                  y2={LAT_H - LAT_BOT}
                  style={{ stroke: col }}
                  strokeOpacity="0.55"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
              );
            })}

            {/* Dedicated 24 px top lane pills clustered within 60 px */}
            {eventClusters.map((cl) => {
              const col = eventColor(cl.primary.to);
              const isMulti = cl.events.length > 1;
              const pillLabel = isMulti ? `${cl.events.length} eventos` : cl.primary.label;
              const pillW = Math.min(96, Math.max(46, pillLabel.length * 6.4 + 14));
              const cx = Math.min(
                W - PAD_R - pillW / 2 - 2,
                Math.max(PAD_L + pillW / 2 + 2, cl.x),
              );
              const tooltipTxt = cl.events
                .map((ev) => `${ev.title} (${formatUtcHhMm(ev.at)} UTC)`)
                .join("\n");

              return (
                <g
                  key={cl.id}
                  className={cl.primary.href ? "cursor-pointer" : undefined}
                  onMouseEnter={() => setHoverCluster(cl)}
                  onMouseLeave={() => setHoverCluster(null)}
                  onClick={(e) => {
                    if (!cl.primary.href) return;
                    e.stopPropagation();
                    if (/^https?:\/\//i.test(cl.primary.href)) {
                      window.open(cl.primary.href, "_blank", "noopener,noreferrer");
                    } else {
                      navigate(cl.primary.href);
                    }
                  }}
                >
                  <title>{tooltipTxt}</title>
                  <rect
                    x={cx - pillW / 2}
                    y={4}
                    width={pillW}
                    height={18}
                    rx={9}
                    style={{ fill: "rgb(var(--surface-2) / 0.96)", stroke: col }}
                    strokeOpacity="0.7"
                    strokeWidth="1"
                  />
                  <text
                    x={cx}
                    y={16}
                    textAnchor="middle"
                    style={{ fill: col }}
                    fontSize="10"
                    fontWeight="600"
                  >
                    {pillLabel}
                  </text>
                  <circle
                    cx={cl.x}
                    cy={LAT_H - LAT_BOT}
                    r="4"
                    style={{ fill: col, stroke: "rgb(var(--bg))" }}
                    strokeWidth="1.2"
                  />
                </g>
              );
            })}

            {/* p50 + shaded p95 band */}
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
                      style={{ stroke: "rgb(var(--accent) / 0.55)" }}
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={cx}
                      cy={yForMsClamped(pt.p50)}
                      r="3"
                      style={{ fill: "rgb(var(--accent))" }}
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
              const botPts = [...run]
                .reverse()
                .map(
                  (p) =>
                    `${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p50).toFixed(1)}`,
                )
                .join(" ");
              return (
                <g key={rIdx}>
                  <polygon
                    points={`${topPts} ${botPts}`}
                    style={{ fill: "rgb(var(--accent) / 0.18)" }}
                  />
                  <polyline
                    points={topPts}
                    fill="none"
                    style={{ stroke: "rgb(var(--accent) / 0.6)" }}
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                  <polyline
                    points={run
                      .map(
                        (p) =>
                          `${xCenterForIdx(p.i).toFixed(1)},${yForMsClamped(p.p50).toFixed(1)}`,
                      )
                      .join(" ")}
                    fill="none"
                    style={{ stroke: "rgb(var(--accent))" }}
                    strokeWidth="2"
                  />
                </g>
              );
            })}

            {/* Clipped spike triangles on top border */}
            {clippedSpikes.map((sp) => {
              const cx = xCenterForIdx(sp.i);
              return (
                <g key={`spike-${sp.i}`}>
                  <polygon
                    points={`${cx},${LAT_TOP + 1} ${cx - 4.5},${LAT_TOP + 9} ${cx + 4.5},${LAT_TOP + 9}`}
                    style={{ fill: "rgb(var(--warn))" }}
                  >
                    <title>{`pico ${Math.round(sp.peakMs)} ms · ${formatUtcHhMm(sp.ts)} UTC`}</title>
                  </polygon>
                </g>
              );
            })}

            {/* Hover crosshair & dots */}
            {hoverIdx !== null && (
              <g>
                <line
                  x1={xCenterForIdx(hoverIdx)}
                  y1={LAT_TOP}
                  x2={xCenterForIdx(hoverIdx)}
                  y2={LAT_H - LAT_BOT}
                  style={{ stroke: "rgb(var(--fg) / 0.55)" }}
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                {buckets[hoverIdx]?.p50 !== null &&
                  buckets[hoverIdx]?.p50 !== undefined && (
                    <circle
                      cx={xCenterForIdx(hoverIdx)}
                      cy={yForMsClamped(buckets[hoverIdx].p50 as number)}
                      r="4"
                      style={{
                        fill: "rgb(var(--accent))",
                        stroke: "rgb(var(--bg))",
                      }}
                      strokeWidth="1.5"
                    />
                  )}
              </g>
            )}

            {/* Round UTC clock X-axis ticks */}
            {clockTicks.map((ms) => {
              const x = xForEpochMs(ms);
              if (x < PAD_L + 14 || x > W - PAD_R - 14) return null;
              return (
                <g key={ms}>
                  <line
                    x1={x}
                    y1={LAT_H - LAT_BOT}
                    x2={x}
                    y2={LAT_H - LAT_BOT + 4}
                    style={{ stroke: "rgb(var(--border))" }}
                  />
                  <text
                    x={x}
                    y={LAT_H - 8}
                    textAnchor="middle"
                    style={{ fill: "rgb(var(--muted))" }}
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

        <StatusBar
          buckets={buckets}
          width={W}
          bucketSeconds={bucketSeconds}
          padLeft={PAD_L}
          padRight={PAD_R}
          hoverIdx={hoverIdx}
          onHoverIdx={setHoverIdx}
          ariaLabel={`Barra de estado proporcional en ${range}`}
        />
      </div>
    </section>
  );
}
