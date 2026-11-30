import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Loader2,
  OctagonAlert,
  PauseCircle,
} from "lucide-react";
import RelativeTime from "../../common/connectivity/RelativeTime";
import type {
  CoverageModuleKey,
  EndpointOverviewPayload,
  VerdictAction,
  VerdictCause,
} from "../../../types/endpointOverview";
import { normalizeSinceIso } from "../../shared/StatusPill";

function CauseIcon({ shape, severity }: { shape: VerdictCause["shape"]; severity: VerdictCause["severity"] }) {
  const cls = severity === "down" ? "text-rose-400 shrink-0" : "text-amber-400 shrink-0";
  if (shape === "octagon") return <OctagonAlert size={14} className={cls} aria-hidden="true" />;
  if (shape === "triangle") return <AlertTriangle size={14} className={cls} aria-hidden="true" />;
  return <Circle size={12} className={`${cls} fill-current`} aria-hidden="true" />;
}

/** Single verdict band summarizing current endpoint health and actionable causes. */
export default function EndpointVerdictBanner({
  verdict,
  onAcknowledge,
  onScanNow,
  onExpandCoverage,
  acknowledgingId,
  scanning = false,
}: {
  verdict: EndpointOverviewPayload["verdict"];
  onAcknowledge: (payload: NonNullable<VerdictAction["payload"]>, causeId: string) => void;
  onScanNow: () => void;
  onExpandCoverage: (module: CoverageModuleKey) => void;
  acknowledgingId: string | null;
  scanning?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);

  if (verdict.level === "healthy" && verdict.causes.length === 0) {
    return (
      <section
        aria-label="Diagnóstico del sitio"
        className="flex items-center justify-between gap-3 rounded-xl border border-border-base bg-bg-card px-4 py-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 size={16} className="text-emerald-400 shrink-0" aria-hidden="true" />
          <p className="text-sm font-medium text-text-main truncate">
            {verdict.headline || "Todo en orden"}
          </p>
        </div>
      </section>
    );
  }

  const tone =
    verdict.level === "danger"
      ? "border-rose-500/35 bg-rose-500/8"
      : verdict.level === "warning"
        ? "border-amber-500/35 bg-amber-500/8"
        : "border-border-base bg-bg-card/80";

  const visibleCauses = showAll ? verdict.causes : verdict.causes.slice(0, 3);
  const hiddenCount = Math.max(0, verdict.causes.length - 3);

  return (
    <section aria-label="Diagnóstico del sitio" className={`rounded-xl border px-4 py-3 space-y-2.5 ${tone}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          {verdict.level === "danger" ? (
            <OctagonAlert size={17} className="text-rose-400 shrink-0" aria-hidden="true" />
          ) : verdict.level === "warning" ? (
            <AlertTriangle size={17} className="text-amber-400 shrink-0" aria-hidden="true" />
          ) : (
            <PauseCircle size={17} className="text-text-dim shrink-0" aria-hidden="true" />
          )}
          <h2 className="text-sm font-semibold text-text-main">{verdict.headline}</h2>
        </div>

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-xs font-medium text-text-muted hover:text-text-main underline-offset-2 hover:underline cursor-pointer !min-h-0"
          >
            {showAll ? "Ver menos" : `+${hiddenCount} más`}
          </button>
        )}
      </div>

      {visibleCauses.length > 0 && (
        <ul className="space-y-2 border-t border-border-base/50 pt-2">
          {visibleCauses.map((cause) => {
            const sinceIso = normalizeSinceIso(cause.since);
            const busyAck = acknowledgingId === cause.id;
            return (
              <li
                key={cause.id}
                className="flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <CauseIcon shape={cause.shape} severity={cause.severity} />
                  <span className="font-medium text-text-main truncate">{cause.text}</span>
                  {cause.badge && (
                    <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 shrink-0">
                      {cause.badge}
                    </span>
                  )}
                  {cause.detail && (
                    <span className="hidden md:inline text-text-dim truncate">
                      · {cause.detail}
                    </span>
                  )}
                  {sinceIso && (
                    <span className="text-[11px] text-text-dim shrink-0">
                      · <RelativeTime value={sinceIso} />
                    </span>
                  )}
                </div>

                {cause.actions.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    {cause.actions.map((action, idx) => {
                      if (action.kind === "acknowledge" && action.payload) {
                        return (
                          <button
                            key={`${cause.id}-ack-${idx}`}
                            type="button"
                            disabled={busyAck}
                            onClick={() => onAcknowledge(action.payload!, cause.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-border-base bg-bg-dark/60 px-2.5 py-1 text-[11px] font-medium text-text-main hover:bg-bg-card transition-colors disabled:opacity-50 cursor-pointer !min-h-0"
                          >
                            {busyAck && <Loader2 size={11} className="animate-spin" />}
                            {action.label}
                          </button>
                        );
                      }
                      if (action.kind === "scan") {
                        return (
                          <button
                            key={`${cause.id}-scan-${idx}`}
                            type="button"
                            disabled={scanning}
                            onClick={onScanNow}
                            className="inline-flex items-center gap-1 rounded-md border border-border-base bg-bg-dark/60 px-2.5 py-1 text-[11px] font-medium text-text-main hover:bg-bg-card transition-colors disabled:opacity-50 cursor-pointer !min-h-0"
                          >
                            {action.label}
                          </button>
                        );
                      }
                      if (action.kind === "expand_coverage" && action.module) {
                        return (
                          <button
                            key={`${cause.id}-cov-${idx}`}
                            type="button"
                            onClick={() => onExpandCoverage(action.module!)}
                            className="inline-flex items-center gap-1 rounded-md border border-border-base bg-bg-dark/60 px-2.5 py-1 text-[11px] font-medium text-text-main hover:bg-bg-card transition-colors cursor-pointer !min-h-0"
                          >
                            {action.label}
                          </button>
                        );
                      }
                      if (action.href) {
                        return (
                          <Link
                            key={`${cause.id}-link-${idx}`}
                            to={action.href}
                            className="inline-flex items-center rounded-md border border-border-base bg-bg-dark/60 px-2.5 py-1 text-[11px] font-medium text-text-main hover:bg-bg-card transition-colors"
                          >
                            {action.label}
                          </Link>
                        );
                      }
                      return null;
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
