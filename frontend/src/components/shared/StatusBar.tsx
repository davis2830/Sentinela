import type { EndpointSeriesBucket } from "../../types/endpointOverview";

interface StatusBarProps {
  buckets: EndpointSeriesBucket[];
  width: number;
  padLeft?: number;
  padRight?: number;
  hoverIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
  eventBuckets?: Set<number>;
  ariaLabel?: string;
}

export default function StatusBar({
  buckets,
  width,
  padLeft = 56,
  padRight = 16,
  hoverIdx,
  onHoverIdx,
  eventBuckets,
  ariaLabel = "Barra de estado proporcional",
}: StatusBarProps) {
  const count = Math.max(1, buckets.length);
  const plotW = Math.max(100, width - padLeft - padRight);
  const segW = plotW / count;
  const H = 40;
  const top = 3;
  const barH = 34;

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
      <div className="flex items-center justify-between gap-2 flex-wrap px-1 text-[11px] text-text-muted">
        <span>Estado del periodo</span>
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-text-dim">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/80" />
            <span>Saludable</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-400/90" />
            <span>Degradado</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/90" />
            <span>Caído</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-500/20 border border-slate-500/30" />
            <span>Sin datos</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-sm border border-slate-500/40"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(135deg, rgba(148,163,184,0.35) 0 2px, transparent 2px 4px)",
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
            <rect width="6" height="6" fill="rgba(71,85,105,0.22)" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="rgba(148,163,184,0.45)"
              strokeWidth="2"
            />
          </pattern>
          <pattern
            id="shared-sb-maint"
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

        {buckets.map((b, i) => {
          const gap = segW > 10 ? 2 : segW > 5 ? 1 : 0.5;
          const x = padLeft + i * segW;
          const w = Math.max(1.5, segW - gap);
          const opacity = hoverIdx === null || hoverIdx === i ? 1 : 0.55;
          const hasEv = eventBuckets?.has(i) ?? false;

          if (b.n === 0) {
            return (
              <rect
                key={b.ts}
                x={x}
                y={top}
                width={w}
                height={barH}
                rx={2}
                fill={
                  b.gap_type === "stopped"
                    ? "url(#shared-sb-stopped)"
                    : "rgba(100,116,139,0.16)"
                }
                stroke={hasEv ? "rgba(226,232,240,0.65)" : "none"}
                strokeWidth={hasEv ? 1 : 0}
                opacity={opacity}
              />
            );
          }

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
            segs.push({ y: curY, h: hFail, fill: "rgba(244,63,94,0.88)" });
            curY += hFail;
          }
          if (hDeg > 0.3) {
            segs.push({ y: curY, h: hDeg, fill: "rgba(251,191,36,0.88)" });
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
              fill: "rgba(16,185,129,0.78)",
            });
          }

          return (
            <g key={b.ts} opacity={opacity}>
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
              {hasEv && (
                <rect
                  x={x + 0.5}
                  y={top + 0.5}
                  width={Math.max(1, w - 1)}
                  height={barH - 1}
                  rx={2}
                  fill="none"
                  stroke="rgba(241,245,249,0.75)"
                  strokeWidth="1"
                />
              )}
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={padLeft + (hoverIdx + 0.5) * segW}
            y1={0}
            x2={padLeft + (hoverIdx + 0.5) * segW}
            y2={H}
            stroke="rgba(241,245,249,0.75)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
      </svg>
    </div>
  );
}
