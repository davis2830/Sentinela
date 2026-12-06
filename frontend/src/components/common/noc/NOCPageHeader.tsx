import React from "react";
import ReloadDataButton from "../ReloadDataButton";

export interface NOCPageHeaderProps {
  title: string;
  /** @deprecated Kept for caller compatibility; redundant uppercase badge pill is no longer rendered. */
  badgeText?: string;
  description?: string;
  icon?: React.ReactNode;
  autoRefresh?: {
    enabled: boolean;
    countdown: number;
    onToggle: () => void;
    intervalSeconds?: number;
    ready?: boolean;
    blockedReason?: string;
  };
  actions?: React.ReactNode;
  queryKeys?: string[];
}

export default function NOCPageHeader({
  title,
  description,
  icon,
  autoRefresh,
  actions,
  queryKeys,
}: NOCPageHeaderProps) {
  const isLive = Boolean(autoRefresh?.enabled && autoRefresh?.ready !== false);
  const isPaused = Boolean(
    autoRefresh && (!autoRefresh.enabled || autoRefresh.ready === false)
  );

  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          {icon && <div className="text-accent shrink-0">{icon}</div>}
          <h1 className="text-xl font-semibold tracking-tight text-fg font-sans">
            {title}
          </h1>
        </div>
        {description && (
          <p className="text-muted text-xs mt-1 font-sans">{description}</p>
        )}
      </div>

      {(actions || queryKeys) && (
        <div
          data-testid="module-header-actions"
          className="flex min-w-0 flex-wrap items-center justify-end gap-2.5"
        >
          {queryKeys && (
            <ReloadDataButton
              queryKeys={queryKeys}
              scanIntervalSeconds={
                autoRefresh?.ready === false
                  ? undefined
                  : autoRefresh?.intervalSeconds
              }
              live={isLive}
              paused={isPaused}
            />
          )}
          {actions}
        </div>
      )}
    </div>
  );
}
