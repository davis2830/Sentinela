import React from 'react';

export interface NOCKpiDistributionItem {
  label: string;
  count: number | string;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

export interface NOCKpiCardProps {
  compact?: boolean;
  title: string;
  icon?: React.ReactNode;
  badge?: {
    text: string;
    variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  };
  value?: string | number;
  valueSuffix?: string;
  valueColor?: string;
  subtitle?: string;
  progress?: {
    value: number; // percentage 0 - 100
    color?: string;
  };
  distribution?: NOCKpiDistributionItem[];
  footer?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export default function NOCKpiCard({
  compact = false,
  title,
  icon,
  badge,
  value,
  valueSuffix,
  valueColor = 'text-text-main',
  subtitle,
  progress,
  distribution,
  footer,
  children,
  className = '',
}: NOCKpiCardProps) {
  if (compact) return <div className={`min-w-0 ${className}`}>
    <div className="flex items-center gap-2 text-xs font-medium text-text-muted">{icon}<span>{title}</span></div>
    {children || <div className="mt-2 flex flex-wrap items-baseline gap-1"><span className={`text-3xl font-semibold tabular-nums break-words ${valueColor}`}>{value}</span>{valueSuffix && <span className="text-sm text-text-muted">{valueSuffix}</span>}</div>}
    {subtitle && <p className="mt-1 text-xs text-text-muted">{subtitle}</p>}
    {footer && <div className="mt-2 text-xs text-text-muted">{footer}</div>}
  </div>;
  const getBadgeClasses = (variant: string = 'neutral') => {
    switch (variant) {
      case 'success':
        return 'bg-ok/10 text-ok border-ok/20';
      case 'warning':
        return 'bg-warn/10 text-warn border-warn/20';
      case 'danger':
        return 'bg-down/10 text-down border-down/20';
      case 'info':
        return 'bg-sky-500/10 text-sky-400 border-sky-500/20';
      default:
        return 'bg-surface-2 text-muted border-border';
    }
  };

  const getDistributionClasses = (variant: string = 'neutral') => {
    switch (variant) {
      case 'success':
        return {
          box: 'bg-ok/10 border-ok/20',
          num: 'text-ok',
          lbl: 'text-ok/80',
        };
      case 'warning':
        return {
          box: 'bg-warn/10 border-warn/20',
          num: 'text-warn',
          lbl: 'text-warn/80',
        };
      case 'danger':
        return {
          box: 'bg-down/10 border-down/20',
          num: 'text-down',
          lbl: 'text-down/80',
        };
      case 'info':
        return {
          box: 'bg-sky-500/10 border-sky-500/20',
          num: 'text-sky-400',
          lbl: 'text-sky-400/80',
        };
      default:
        return {
          box: 'bg-bg-dark border-border-base',
          num: 'text-text-main',
          lbl: 'text-text-dim',
        };
    }
  };

  return (
    <div
      className={`metric-panel transition-colors ${className}`}
    >
      {/* Top row: Title + Icon and optional Badge */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-muted flex items-center gap-1.5 truncate">
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="truncate">{title}</span>
        </span>
        {badge && (
          <span
            className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${getBadgeClasses(
              badge.variant
            )}`}
          >
            {badge.text}
          </span>
        )}
      </div>

      {/* Main Content */}
      {children ? (
        <div className="my-2">{children}</div>
      ) : (
        <>
          {value !== undefined && (
            <div className="my-2 flex items-baseline gap-2">
              <span
                className={`text-2xl metric-value ${valueColor}`}
              >
                {value}
              </span>
              {valueSuffix && (
                <span className="text-xs text-text-dim font-medium font-sans">
                  {valueSuffix}
                </span>
              )}
            </div>
          )}

          {/* Optional Progress / Gauge Bar */}
          {progress && (
            <div className="w-full bg-bg-dark h-1 rounded-full overflow-hidden mt-1 mb-2">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  progress.color ||
                  (progress.value >= 99
                    ? 'bg-ok'
                    : progress.value >= 95
                    ? 'bg-warn'
                    : 'bg-down')
                }`}
                style={{ width: `${Math.min(Math.max(progress.value, 0), 100)}%` }}
              />
            </div>
          )}

          {/* Optional Sub-grid Distribution (Online / Lento / Caído) */}
          {distribution && distribution.length > 0 && (
            <div
              className={`grid gap-2 text-center pt-1 mt-1 grid-cols-${distribution.length}`}
              style={{
                gridTemplateColumns: `repeat(${distribution.length}, minmax(0, 1fr))`,
              }}
            >
              {distribution.map((item, idx) => {
                const styles = getDistributionClasses(item.variant);
                return (
                  <div
                    key={idx}
                    className={`${styles.box} border rounded-xl py-1.5 px-1`}
                  >
                    <div className={`text-base font-bold ${styles.num}`}>
                      {item.count}
                    </div>
                    <div className={`text-xs font-medium ${styles.lbl} truncate`}>
                      {item.label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {subtitle && (
            <p className="text-xs text-text-muted truncate mt-0.5 font-sans">
              {subtitle}
            </p>
          )}
        </>
      )}

      {/* Footer slot */}
      {footer && (
        <div className="text-xs text-text-muted pt-2 mt-2 border-t border-border-base/40">
          {footer}
        </div>
      )}
    </div>
  );
}
