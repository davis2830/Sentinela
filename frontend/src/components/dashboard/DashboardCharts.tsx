import { useMemo, useState } from "react";
import type {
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

function formatUtcTick(epochMs: number, range: DashboardRange): string {
  const d = new Date(epochMs);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  if (range === "7d") {
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}/${mo} ${hh}:00`;
  }
  return `${hh}:${mm}`;
}

function formatUtcFull(epochMs: number): string {
  const d = new Date(epochMs);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mo = d
    .toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" })
    .replace(/\.$/, "");
  return `${dd} ${mo} · ${hh}:${mm} UTC`;
}

function niceCeil(maxVal: number): { yMax: number; ticks: number[] } {
  if (maxVal <= 0) return { yMax: 100, ticks: [0, 50, 100] };
  const rawStep = maxVal / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const yMax = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return { yMax, ticks };
}

interface DashboardChartsProps {
  series: DashboardSeriesBucket[];
  range: DashboardRange;
  latencyLimitMs: number | null;
  activeModule: DashboardModuleKey | null;
}

export default function DashboardCharts({
  series,
  range,
  latencyLimitMs,
  activeModule,
}: DashboardChartsProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const hasAnyData = useMemo(
    () => series.some((b) => b.n > 0),
    [series],
  );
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

  // SVG layout dimensions (responsive via viewBox)
  const W = 900;
  const PAD_L = 48;
  const PAD_R = 14;
  const PLOT_W = W - PAD_L - PAD_R;

  const STATUS_H = 38;
  const LAT_H = 160;
  const LAT_TOP = 10;
  const LAT_BOT = 24;
  const LAT_PLOT_H = LAT_H - LAT_TOP - LAT_BOT;

  const count = Math.max(1, series.length);
  const xForIdx = (i: number) =>
    count === 1 ? PAD_L + PLOT_W / 2 : PAD_L + (i / (count - 1)) * PLOT_W;

  const { yMax, ticks } = useMemo(() => {
    let maxMs = 0;
    for (const b of series) {
      if (b.p95 !== null && b.p95 > maxMs) maxMs = b.p95;
      if (b.p50 !== null && b.p50 > maxMs) maxMs = b.p50;
    }
    if (showLimit && latencyLimitMs && latencyLimitMs > maxMs) {
      maxMs = latencyLimitMs;
    }
    return niceCeil(maxMs * 1.1);
  }, [series, showLimit, latencyLimitMs]);

  const yForMs = (ms: number) =>
    LAT_TOP + LAT_PLOT_H - Math.min(1, Math.max(0, ms / yMax)) * LAT_PLOT_H;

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

  // 5 evenly spaced X-axis labels
  const xTickIndices = useMemo(() => {
    if (series.length === 0) return [];
    if (series.length <= 5) return series.map((_, i) => i);
    const idxs = [0, 0.25, 0.5, 0.75, 1].map((f) =>
      Math.round(f * (series.length - 1)),
    );
    return Array.from(new Set(idxs));
  }, [series]);

  const hovered = hoverIdx !== null ? series[hoverIdx] ?? null : null;

  const handlePointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (series.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const frac = Math.min(1, Math.max(0, (relX - PAD_L) / PLOT_W));
    const idx = Math.min(
      series.length - 1,
      Math.max(0, Math.round(frac * (series.length - 1))),
    );
    setHoverIdx(idx);
  };

  return (
    <section
      aria-label="Estado del servicio y latencia"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden"
    >
      {/* Header + live synchronized hover readout */}
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-xs font-semibold text-text-main">
            Estado y latencia
          </h2>
          <span className="text-[11px] px-1.5 py-px rounded border border-border-base bg-bg-dark text-text-muted">
            {scopeLabel}
          </span>
          <span className="text-[11px] font-mono text-text-dim">
            {RANGE_LABELS[range]} · UTC
          </span>
        </div>

        {/* Synchronized readout for hovered bucket */}
        <div className="text-[11px] font-mono text-text-muted tabular-nums min-h-[16px] flex items-center gap-2.5 flex-wrap">
          {hovered ? (
            <>
              <span className="text-text-main font-semibold">
                {formatUtcFull(hovered.ts)}
              </span>
              {hovered.n === 0 ? (
                <span className="text-text-dim">Sin mediciones</span>
              ) : (
                <>
                  <span className="text-emerald-400">ok {hovered.ok}</span>
                  {hovered.degraded > 0 && (
                    <span className="text-amber-400">
                      deg {hovered.degraded}
                    </span>
                  )}
                  {hovered.fail > 0 && (
                    <span className="text-rose-400">caído {hovered.fail}</span>
                  )}
                  {hovered.maintenance > 0 && (
                    <span className="text-slate-400">
                      mant {hovered.maintenance}
                    </span>
                  )}
                  {hovered.p50 !== null && (
                    <span className="text-text-main">
                      p50 {Math.round(hovered.p50)} ms
                    </span>
                  )}
                  {hovered.p95 !== null && (
                    <span className="text-emerald-300/90">
                      p95 {Math.round(hovered.p95)} ms
                    </span>
                  )}
                  <span className="text-text-dim">n = {hovered.n}</span>
                </>
              )}
            </>
          ) : (
            <span className="text-text-dim">
              p50 línea · p95 banda · pasa el cursor para inspeccionar
            </span>
          )}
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
        <div className="px-3 pt-3 pb-2 space-y-2">
          {/* Chart 1: StatusBar (~40px) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1 text-[10px] text-text-dim">
              <span>Estado del periodo · {scopeLabel}</span>
              <span className="font-mono">
                {series.length} bloques
              </span>
            </div>
            <svg
              viewBox={`0 0 ${W} ${STATUS_H}`}
              className="w-full h-[38px] block select-none"
              onMouseMove={handlePointerMove}
              onMouseLeave={() => setHoverIdx(null)}
              role="img"
              aria-label={`Barra de estado de ${scopeLabel} en ${RANGE_LABELS[range]}`}
            >
              <defs>
                <pattern
                  id="dash-maint-hatch"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" fill="rgba(100,116,139,0.22)" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="rgba(148,163,184,0.55)"
                    strokeWidth="2"
                  />
                </pattern>
              </defs>

              {series.map((b, i) => {
                const segW = PLOT_W / series.length;
                const gap = series.length > 90 ? 0.6 : 1.5;
                const x = PAD_L + i * segW;
                const w = Math.max(1, segW - gap);

                let fill = "rgba(100,116,139,0.16)";
                if (b.fail > 0) fill = "rgba(244,63,94,0.85)";
                else if (b.degraded > 0) fill = "rgba(251,191,36,0.85)";
                else if (b.maintenance > 0 && b.ok === 0)
                  fill = "url(#dash-maint-hatch)";
                else if (b.ok > 0) fill = "rgba(16,185,129,0.72)";

                return (
                  <rect
                    key={b.ts}
                    x={x}
                    y={4}
                    width={w}
                    height={STATUS_H - 8}
                    rx={1.5}
                    fill={fill}
                    opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.65}
                  />
                );
              })}

              {hoverIdx !== null && (
                <line
                  x1={xForIdx(hoverIdx)}
                  y1={0}
                  x2={xForIdx(hoverIdx)}
                  y2={STATUS_H}
                  stroke="rgba(226,232,240,0.65)"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
              )}
            </svg>
          </div>

          {/* Chart 2: LatencyBand p50 + shaded p95 (~160px) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1 text-[10px] text-text-dim">
              <span>Latencia p50 / p95 (solo respuestas correctas)</span>
              <span className="font-mono">ms</span>
            </div>

            {!hasLatencyData ? (
              <div className="h-[140px] rounded-xl border border-dashed border-border-base/70 bg-bg-dark/30 grid place-items-center text-xs text-text-dim">
                Sin respuestas correctas para calcular latencia en este rango
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${W} ${LAT_H}`}
                className="w-full h-[160px] block select-none"
                onMouseMove={handlePointerMove}
                onMouseLeave={() => setHoverIdx(null)}
                role="img"
                aria-label={`Latencia p50 y p95 de ${scopeLabel} en ${RANGE_LABELS[range]}`}
              >
                {/* Y-axis grid & round labels (always from 0) */}
                {ticks.map((t) => {
                  const y = yForMs(t);
                  return (
                    <g key={t}>
                      <line
                        x1={PAD_L}
                        y1={y}
                        x2={W - PAD_R}
                        y2={y}
                        stroke="rgba(148,163,184,0.14)"
                        strokeWidth="1"
                      />
                      <text
                        x={PAD_L - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill="rgba(148,163,184,0.72)"
                        fontSize="10"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {t}
                      </text>
                    </g>
                  );
                })}

                {/* Latency limit line (ONLY when filtered to 1 module) */}
                {showLimit && latencyLimitMs && (
                  <g>
                    <line
                      x1={PAD_L}
                      y1={yForMs(latencyLimitMs)}
                      x2={W - PAD_R}
                      y2={yForMs(latencyLimitMs)}
                      stroke="rgba(251,191,36,0.75)"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={W - PAD_R - 4}
                      y={Math.max(LAT_TOP + 10, yForMs(latencyLimitMs) - 4)}
                      textAnchor="end"
                      fill="rgba(251,191,36,0.9)"
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      Límite {Math.round(latencyLimitMs)} ms
                    </text>
                  </g>
                )}

                {/* Contiguous p50..p95 shaded bands + p50 line + p95 upper stroke */}
                {latencyRuns.map((run, rIdx) => {
                  if (run.length === 1) {
                    const pt = run[0];
                    const cx = xForIdx(pt.i);
                    return (
                      <g key={rIdx}>
                        <line
                          x1={cx}
                          y1={yForMs(pt.p50)}
                          x2={cx}
                          y2={yForMs(pt.p95)}
                          stroke="rgba(52,211,153,0.45)"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <circle
                          cx={cx}
                          cy={yForMs(pt.p50)}
                          r="2.5"
                          fill="#34d399"
                        />
                      </g>
                    );
                  }

                  const topPts = run
                    .map((p) => `${xForIdx(p.i).toFixed(1)},${yForMs(p.p95).toFixed(1)}`)
                    .join(" ");
                  const botPtsReversed = [...run]
                    .reverse()
                    .map((p) => `${xForIdx(p.i).toFixed(1)},${yForMs(p.p50).toFixed(1)}`)
                    .join(" ");
                  const p50Path = run
                    .map(
                      (p, k) =>
                        `${k === 0 ? "M" : "L"}${xForIdx(p.i).toFixed(1)},${yForMs(p.p50).toFixed(1)}`,
                    )
                    .join(" ");
                  const p95Path = run
                    .map(
                      (p, k) =>
                        `${k === 0 ? "M" : "L"}${xForIdx(p.i).toFixed(1)},${yForMs(p.p95).toFixed(1)}`,
                    )
                    .join(" ");

                  return (
                    <g key={rIdx}>
                      <polygon
                        points={`${topPts} ${botPtsReversed}`}
                        fill="rgba(52,211,153,0.16)"
                      />
                      <path
                        d={p95Path}
                        fill="none"
                        stroke="rgba(52,211,153,0.48)"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />
                      <path
                        d={p50Path}
                        fill="none"
                        stroke="#34d399"
                        strokeWidth="1.75"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    </g>
                  );
                })}

                {/* Synchronized hover cursor + active points */}
                {hoverIdx !== null && (
                  <g>
                    <line
                      x1={xForIdx(hoverIdx)}
                      y1={LAT_TOP}
                      x2={xForIdx(hoverIdx)}
                      y2={LAT_H - LAT_BOT}
                      stroke="rgba(226,232,240,0.65)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    {hovered && hovered.p95 !== null && (
                      <circle
                        cx={xForIdx(hoverIdx)}
                        cy={yForMs(hovered.p95)}
                        r="3"
                        fill="#6ee7b7"
                        stroke="#090d14"
                        strokeWidth="1.2"
                      />
                    )}
                    {hovered && hovered.p50 !== null && (
                      <circle
                        cx={xForIdx(hoverIdx)}
                        cy={yForMs(hovered.p50)}
                        r="3.5"
                        fill="#34d399"
                        stroke="#090d14"
                        strokeWidth="1.2"
                      />
                    )}
                  </g>
                )}

                {/* Shared UTC X-axis labels */}
                {xTickIndices.map((idx, pos) => {
                  const anchor =
                    pos === 0
                      ? "start"
                      : pos === xTickIndices.length - 1
                        ? "end"
                        : "middle";
                  return (
                    <text
                      key={idx}
                      x={xForIdx(idx)}
                      y={LAT_H - 6}
                      textAnchor={anchor}
                      fill="rgba(148,163,184,0.72)"
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {formatUtcTick(series[idx].ts, range)}
                    </text>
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
