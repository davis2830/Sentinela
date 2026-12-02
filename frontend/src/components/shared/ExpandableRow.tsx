import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export default function ExpandableRow({
  leading,
  title,
  subtitle,
  middle,
  trailing,
  actions,
  expanded,
  onToggle,
  children,
  responsive = false,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  middle?: ReactNode;
  trailing?: ReactNode;
  actions?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  children?: ReactNode;
  responsive?: boolean;
}) {
  return (
    <div className={responsive ? "endpoint-coverage-row border-b border-border-base/70 last:border-b-0" : "border-b border-border-base/70 last:border-b-0"}>
      <div className="flex items-center gap-3 min-h-[48px] px-3 py-2 hover:bg-bg-card-hover/60 transition-colors">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg rounded-lg !min-h-0"
        >
          {leading ? <span className="shrink-0">{leading}</span> : null}
          <span className="min-w-0 flex-1 expandable-row-label">
            <span className="block text-xs font-semibold text-text-main truncate">
              {title}
            </span>
            {subtitle ? (
              <span className="block text-[11px] text-text-dim truncate">
                {subtitle}
              </span>
            ) : null}
          </span>
          {middle ? <span className="shrink-0 expandable-row-status">{middle}</span> : null}
          {trailing ? (
            <span className="shrink-0 text-xs font-mono text-text-main tabular-nums">
              {trailing}
            </span>
          ) : null}
          {children ? (
            expanded ? (
              <ChevronDown size={14} className="shrink-0 text-text-dim" />
            ) : (
              <ChevronRight size={14} className="shrink-0 text-text-dim" />
            )
          ) : null}
        </button>
        {actions ? <div className="shrink-0 flex items-center gap-1">{actions}</div> : null}
      </div>
      {expanded && children ? (
        <div className="px-4 pb-3 pt-1 bg-bg-dark/40 border-t border-border-base/40 text-xs">
          {children}
        </div>
      ) : null}
    </div>
  );
}
