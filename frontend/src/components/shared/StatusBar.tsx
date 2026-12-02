import { useMemo } from "react";
import type { EndpointSeriesBucket } from "../../types/endpointOverview";

interface StatusBarProps {
  buckets: EndpointSeriesBucket[];
  width: number;
  bucketSeconds?: number;
  padLeft?: number;
  padRight?: number;
  hoverIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
  ariaLabel?: string;
}

function formatUtcHhMm(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function formatUtcSpan(fromMs: number, toMs: number): string {
  const f = new Date(fromMs);
  const t = new Date(toMs);
  const sameDay =
    f.getUTCFullYear() === t.getUTCFullYear() &&
    f.getUTCMonth() === t.getUTCMonth() &&
    f.getUTCDate() === t.getUTCDate();
  const fStr = sameDay
    ? formatUtcHhMm(fromMs)
    : `${String(f.getUTCDate()).padStart(2, "0")}/${String(f.getUTCMonth() + 1).padStart(2, "0")} ${formatUtcHhMm(fromMs)}`;
  const endsNearNow = Date.now() - toMs <= 180_000;
  const tStr = endsNearNow
    ? "hoy"
    : sameDay
      ? formatUtcHhMm(toMs)
      : `${String(t.getUTCDate()).padStart(2, "0")}/${String(t.getUTCMonth() + 1).padStart(2, "0")} ${formatUtcHhMm(toMs)}`;
  return `${fStr} – ${tStr} UTC`;
}

/** Proportional state bar collapsing contiguous gaps cleanly with UTC captions and tooltips. */
export default function StatusBar({
  buckets,
  width,
  bucketSeconds = 300,
  padLeft = 56,
  padRight = 16,
  hoverIdx,
  onHoverIdx,
  ariaLabel = "Barra de estado proporcional",
}: StatusBarProps) {
  const count = Math.max(1, buckets.length);
  const plotW = Math.max(100, width - padLeft - padRight);
  const segW = plotW / count;
  const bucketMs = bucketSeconds * 1000;
  const H = 42;
  const top = 3;
  const barH = 34;

  const segments = useMemo(() => {
    const out: Array<
      | {
          kind: "gap";
          startIdx: number;
          endIdx: number;
          gapType: "stopped" | "no_data";
          fromMs: number;
          toMs: number;
        }
      | { kind: "bar"; idx: number; bucket: EndpointSeriesBucket }
    > = [];

    let i = 0;
    while (i < buckets.length) {
      const b = buckets[i];
      if (b.n === 0) {
        const gType = b.gap_type === "stopped" ? "stopped" : "no_data";
        const startIdx = i;
        while (
          i + 1 < buckets.length &&
          buckets[i + 1].n === 0 &&
          (buckets[i + 1].gap_type === "stopped" ? "stopped" : "no_data") === gType
        ) {
          i += 1;
        }
        const firstB = buckets[startIdx];
        const lastB = buckets[i];
        out.push({
          kind: "gap",
          startIdx,
          endIdx: i,
          gapType: gType,
          fromMs: firstB.gap_from_ts ?? firstB.ts,
          toMs: lastB.gap_to_ts ?? lastB.ts + bucketMs,
        });
        i += 1;
        continue;
      }
      out.push({ kind: "bar", idx: i, bucket: b });
      i += 1;
    }
    return out;
  }, [buckets, bucketMs]);

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!buckets.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const idx = Math.floor((relX - padLeft) / segW);
    if (idx >= 0 && idx < buckets.length) {
      onHoverIdx(idx);
    } else {
      onHoverIdx(null);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[11px] text-muted">
        <span>Estado del periodo</span>
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-ok/85" />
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
            <span className="h-2.5 w-2.5 rounded-sm bg-nodata/20 border border-border" />
            <span>Sin datos</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm border border-border"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(45deg, rgb(var(--border)) 0 1px, transparent 1px 6px)",
              }}
            />
            <span>Monitoreo detenido</span>
          </span>
        </div>
      </div>

      <svg
        width={width}
        height={H}
        className="w-full block select-none"
        onMouseMove={handleMove}
        onMouseLeave={() => onHoverIdx(null)}
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <pattern
            id="shared-sb-stopped"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" style={{ fill: "rgb(var(--surface-2) / 0.55)" }} />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              style={{ stroke: "rgb(var(--border))" }}
              strokeWidth="1.5"
            />
          </pattern>
          <pattern
            id="shared-sb-maint"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <rect width="6" height="6" style={{ fill: "rgb(var(--nodata) / 0.22)" }} />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              style={{ stroke: "rgb(var(--nodata) / 0.65)" }}
              strokeWidth="1.5"
            />
          </pattern>
        </defs>

        {segments.map((seg) => {
          if (seg.kind === "gap") {
            const x = padLeft + seg.startIdx * segW;
            const spanCount = seg.endIdx - seg.startIdx + 1;
            const gapBetween = segW > 10 ? 2 : segW > 5 ? 1 : 0.5;
            const totalW = Math.max(2, spanCount * segW - gapBetween);
            const spanTxt = `${seg.gapType === "stopped" ? "Monitoreo detenido" : "Sin datos"} · ${formatUtcSpan(seg.fromMs, seg.toMs)}`;
            const hoveredInGap =
              hoverIdx !== null && hoverIdx >= seg.startIdx && hoverIdx <= seg.endIdx;
            const opacity = hoverIdx === null || hoveredInGap ? 1 : 0.6;
            const pillW = Math.min(totalW - 16, Math.max(150, spanTxt.length * 6.2 + 20));
            const showLabel = totalW >= 210;

            return (
              <g key={`gap-${seg.startIdx}-${seg.endIdx}`} opacity={opacity}>
                <rect
                  x={x}
                  y={top}
                  width={totalW}
                  height={barH}
                  rx={3}
                  fill={
                    seg.gapType === "stopped"
                      ? "url(#shared-sb-stopped)"
                      : "rgb(var(--nodata) / 0.16)"
                  }
                  style={{ stroke: "rgb(var(--border))" }}
                  strokeWidth="0.75"
                >
                  <title>{spanTxt}</title>
                </rect>
                {showLabel && (
                  <g pointerEvents="none">
                    <rect
                      x={x + (totalW - pillW) / 2}
                      y={top + 8}
                      width={pillW}
                      height={18}
                      rx={9}
                      style={{
                        fill: "rgb(var(--surface-2) / 0.94)",
                        stroke: "rgb(var(--border))",
                      }}
                      strokeWidth="0.75"
                    />
                    <text
                      x={x + totalW / 2}
                      y={top + 20.5}
                      textAnchor="middle"
                      style={{ fill: "rgb(var(--fg))" }}
                      fontSize="10.5"
                      fontFamily="ui-sans-serif, system-ui, sans-serif"
                    >
                      {spanTxt}
                    </text>
                  </g>
                )}
              </g>
            );
          }

          const b = seg.bucket;
          const i = seg.idx;
          const gap = segW > 10 ? 2 : segW > 5 ? 1 : 0.5;
          const x = padLeft + i * segW;
          const w = Math.max(1.5, segW - gap);
          const opacity = hoverIdx === null || hoverIdx === i ? 1 : 0.55;

          const okSec = b.ok_sec ?? b.ok;
          const degSec = b.degraded_sec ?? b.degraded;
          const failSec = b.fail_sec ?? b.fail;
          const maintSec = b.maint_sec ?? b.maintenance;
          const totSec = Math.max(0.001, okSec + degSec + failSec + maintSec);

          const hFail = (failSec / totSec) * barH;
          const hDeg = (degSec / totSec) * barH;
          const hMaint = (maintSec / totSec) * barH;
          const hOk = Math.max(0, barH - hFail - hDeg - hMaint);

          let curY = top;
          const segs: Array<{ y: number; h: number; fill: string }> = [];
          if (hFail > 0.3) {
            segs.push({ y: curY, h: hFail, fill: "rgb(var(--down) / 0.88)" });
            curY += hFail;
          }
          if (hDeg > 0.3) {
            segs.push({ y: curY, h: hDeg, fill: "rgb(var(--warn) / 0.88)" });
            curY += hDeg;
          }
          if (hMaint > 0.3) {
            segs.push({ y: curY, h: hMaint, fill: "url(#shared-sb-maint)" });
            curY += hMaint;
          }
          if (hOk > 0.3) {
            segs.push({
              y: curY,
              h: Math.max(0, top + barH - curY),
              fill: "rgb(var(--ok) / 0.82)",
            });
          }

          const stateParts = [
            b.ok > 0 ? `ok ${b.ok}` : null,
            b.degraded > 0 ? `lento ${b.degraded}` : null,
            b.fail > 0 ? `caído ${b.fail}` : null,
            b.maintenance > 0 ? `mant. ${b.maintenance}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          const barTitle = `${formatUtcHhMm(b.ts)}–${formatUtcHhMm(b.ts + bucketMs)} UTC · ${stateParts || "sin mediciones"}`;

          return (
            <g key={b.ts} opacity={opacity}>
              <title>{barTitle}</title>
              {segs.map((s, idx) => (
                <rect
                  key={idx}
                  x={x}
                  y={s.y}
                  width={w}
                  height={s.h}
                  rx={segs.length === 1 ? 2 : 0.5}
                  fill={s.fill}
                />
              ))}
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={padLeft + (hoverIdx + 0.5) * segW}
            y1={0}
            x2={padLeft + (hoverIdx + 0.5) * segW}
            y2={H}
            style={{ stroke: "rgb(var(--fg) / 0.55)" }}
            strokeWidth="1"
            strokeDasharray="2 2"
            pointerEvents="none"
          />
        )}
      </svg>
    </div>
  );
}
