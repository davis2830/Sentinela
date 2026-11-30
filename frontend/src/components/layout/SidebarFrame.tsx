import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  type LucideIcon,
} from "lucide-react";

export interface NavAttentionCount {
  critical: number;
  warning: number;
}

export interface SidebarEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  attention?: NavAttentionCount;
  planHint?: string;
}

export interface SidebarGroup {
  id: string;
  title: string;
  icon: LucideIcon;
  items: SidebarEntry[];
  defaultOpen?: boolean;
  attention?: NavAttentionCount;
}

export interface SidebarSection {
  id?: string;
  label?: string;
  items?: SidebarEntry[];
  groups?: SidebarGroup[];
}

export interface SidebarFooterMeta {
  organizationName: string;
  planName: string;
  planTier?: string;
  usageText?: string;
  showUpgrade?: boolean;
}

interface SidebarFrameProps {
  sections: SidebarSection[];
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  className?: string;
  footerMeta?: SidebarFooterMeta;
  footer?: string;
}

function AttentionDot({
  attention,
  compact = false,
}: {
  attention?: NavAttentionCount;
  compact?: boolean;
}) {
  if (!attention) return null;
  const isCritical = attention.critical > 0;
  const isWarning = !isCritical && attention.warning > 0;
  if (!isCritical && !isWarning) return null;

  const tooltip = isCritical
    ? `${attention.critical} ${attention.critical === 1 ? "caído" : "caídos"}${
        attention.warning > 0
          ? ` · ${attention.warning} ${attention.warning === 1 ? "degradado" : "degradados"}`
          : ""
      }`
    : `${attention.warning} ${attention.warning === 1 ? "degradado" : "degradados"}`;

  if (compact) {
    return (
      <span
        title={tooltip}
        aria-label={tooltip}
        className={`h-2 w-2 rounded-full shrink-0 ${
          isCritical
            ? "bg-rose-500 animate-pulse motion-reduce:animate-none"
            : "bg-amber-400"
        }`}
      />
    );
  }

  return (
    <span
      title={tooltip}
      aria-label={tooltip}
      className="inline-flex items-center gap-1.5 shrink-0"
    >
      <span
        className={`h-2 w-2 rounded-full ${
          isCritical
            ? "bg-rose-500 animate-pulse motion-reduce:animate-none"
            : "bg-amber-400"
        }`}
      />
    </span>
  );
}

/**
 * Delayed 300ms tooltip for collapsed single items.
 */
function CollapsedTooltip({
  label,
  anchorRect,
}: {
  label: string;
  anchorRect: DOMRect | null;
}) {
  if (!anchorRect || typeof document === "undefined") return null;
  return createPortal(
    <div
      role="tooltip"
      style={{
        position: "fixed",
        top: anchorRect.top + anchorRect.height / 2,
        left: anchorRect.right + 10,
        transform: "translateY(-50%)",
      }}
      className="z-50 pointer-events-none rounded-lg border border-border-accent/80 bg-bg-dark px-2.5 py-1.5 text-xs font-medium text-text-main shadow-xl whitespace-nowrap animate-in fade-in duration-150 motion-reduce:animate-none"
    >
      {label}
    </div>,
    document.body,
  );
}

/**
 * Floating flyout menu for groups when the sidebar is collapsed.
 */
function CollapsedGroupFlyout({
  group,
  anchorRect,
  onEnter,
  onLeave,
  onNavigate,
}: {
  group: SidebarGroup;
  anchorRect: DOMRect;
  onEnter: () => void;
  onLeave: () => void;
  onNavigate?: () => void;
}) {
  if (typeof document === "undefined") return null;
  const estimatedHeight = Math.min(340, 44 + group.items.length * 38);
  const maxTop = Math.max(12, window.innerHeight - estimatedHeight - 12);
  const top = Math.min(anchorRect.top, maxTop);
  const GroupIcon = group.icon;

  return createPortal(
    <div
      role="menu"
      aria-label={group.title}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      style={{
        position: "fixed",
        top,
        left: anchorRect.right + 8,
      }}
      className="z-50 w-56 rounded-xl border border-border-accent/80 bg-bg-dark/95 backdrop-blur-md p-1.5 shadow-2xl animate-in fade-in duration-150 motion-reduce:animate-none"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-border-base/60 mb-1">
        <span className="flex items-center gap-2 text-xs font-semibold text-text-main">
          <GroupIcon size={15} className="text-accent-green shrink-0" />
          <span>{group.title}</span>
        </span>
        <AttentionDot attention={group.attention} compact />
      </div>
      <div className="space-y-0.5">
        {group.items.map((item) => {
          const isExternal = /^https?:\/\//i.test(item.to);
          const content = (
            <>
              <span className="truncate">{item.label}</span>
              <span className="flex items-center gap-1.5 shrink-0">
                {item.planHint && (
                  <span title={item.planHint} className="text-amber-400/80">
                    <Lock size={11} />
                  </span>
                )}
                <AttentionDot attention={item.attention} compact />
              </span>
            </>
          );
          const cls = `flex h-9 items-center justify-between gap-2 rounded-lg px-2.5 text-[13px] font-medium transition-colors duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-1 focus-visible:ring-offset-bg-dark ${
            item.active
              ? "bg-accent-green/10 text-white"
              : item.planHint
                ? "text-slate-500 hover:bg-white/[0.05] hover:text-slate-200"
                : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
          }`;

          if (isExternal) {
            return (
              <a
                key={item.to}
                href={item.to}
                role="menuitem"
                className={cls}
                onClick={onNavigate}
              >
                {content}
              </a>
            );
          }

          return (
            <Link
              key={item.to}
              to={item.to}
              role="menuitem"
              aria-current={item.active ? "page" : undefined}
              className={cls}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                onNavigate?.();
              }}
            >
              {content}
            </Link>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Sentinel SidebarFrame:
 * - Uniform 40px top-level/group rows, 36px subitems, 2px gap, 8px radius, 12px horizontal padding.
 * - Vertical guide line aligned exactly with parent icon center (x = 21px); all labels align at x = 42px.
 * - Single visual highlight: active group gets subtle teal tint (no bg), active item gets teal/10 bg + sliding 2.5px rail.
 * - Single open accordion group at a time with smooth height animation and 180deg chevron rotation.
 * - Collapsed mode with 300ms tooltips and hover/focus flyouts for groups.
 * - Scroll fade masks + hover-only thin scrollbar + prefers-reduced-motion compliance.
 */
export default function SidebarFrame({
  sections,
  collapsed,
  onToggle,
  onNavigate,
  className = "",
  footerMeta,
  footer = "Sentinel",
}: SidebarFrameProps) {
  const allGroups = sections.flatMap((s) => s.groups || []);
  const activeGroupId =
    allGroups.find((g) => g.items.some((i) => i.active))?.id ?? null;

  // Only one accordion group open at a time
  const [openGroupId, setOpenGroupId] = useState<string | null>(
    () =>
      activeGroupId ??
      allGroups.find((g) => g.defaultOpen)?.id ??
      allGroups[0]?.id ??
      null,
  );

  useEffect(() => {
    if (activeGroupId) {
      setOpenGroupId(activeGroupId);
    }
  }, [activeGroupId]);

  // Sliding active indicator (tracks real active route element)
  const navContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const hasMeasuredRef = useRef(false);
  const [indicator, setIndicator] = useState<{
    top: number;
    height: number;
    visible: boolean;
    animate: boolean;
  }>({ top: 0, height: 0, visible: false, animate: false });

  const measureActiveIndicator = useCallback(() => {
    const container = navContainerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      '[data-nav-active="true"]',
    );
    if (!activeEl) {
      setIndicator((prev) => ({ ...prev, visible: false }));
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    if (elRect.height < 4) {
      setIndicator((prev) => ({ ...prev, visible: false }));
      return;
    }
    const nextTop = elRect.top - containerRect.top;
    const nextHeight = elRect.height;
    const shouldAnimate = hasMeasuredRef.current;
    hasMeasuredRef.current = true;
    setIndicator({
      top: nextTop,
      height: nextHeight,
      visible: true,
      animate: shouldAnimate,
    });
  }, []);

  useLayoutEffect(() => {
    measureActiveIndicator();
    // Re-measure right after accordion transition (200ms) so sliding indicator lands precisely
    const t = window.setTimeout(measureActiveIndicator, 220);
    return () => window.clearTimeout(t);
  }, [sections, openGroupId, collapsed, measureActiveIndicator]);

  useEffect(() => {
    const onResize = () => measureActiveIndicator();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [measureActiveIndicator]);

  // Scroll fade masks (top/bottom)
  const [scrollFade, setScrollFade] = useState({ top: false, bottom: false });
  const updateScrollFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > 4;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 4;
    setScrollFade((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);

  useEffect(() => {
    updateScrollFade();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateScrollFade);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateScrollFade, openGroupId, collapsed]);

  // Collapsed hover flyout & 300ms tooltip state
  const [flyout, setFlyout] = useState<{
    group: SidebarGroup;
    rect: DOMRect;
  } | null>(null);
  const flyoutTimerRef = useRef<number | null>(null);

  const [tooltip, setTooltip] = useState<{
    label: string;
    rect: DOMRect;
  } | null>(null);
  const tooltipTimerRef = useRef<number | null>(null);

  const clearFlyoutTimer = () => {
    if (flyoutTimerRef.current) {
      window.clearTimeout(flyoutTimerRef.current);
      flyoutTimerRef.current = null;
    }
  };

  const openFlyout = (group: SidebarGroup, el: HTMLElement) => {
    clearFlyoutTimer();
    setTooltip(null);
    setFlyout({ group, rect: el.getBoundingClientRect() });
  };

  const scheduleCloseFlyout = () => {
    clearFlyoutTimer();
    flyoutTimerRef.current = window.setTimeout(() => {
      setFlyout(null);
    }, 130);
  };

  const scheduleTooltip = (label: string, el: HTMLElement) => {
    if (tooltipTimerRef.current) window.clearTimeout(tooltipTimerRef.current);
    const rect = el.getBoundingClientRect();
    tooltipTimerRef.current = window.setTimeout(() => {
      setTooltip({ label, rect });
    }, 300);
  };

  const hideTooltip = () => {
    if (tooltipTimerRef.current) {
      window.clearTimeout(tooltipTimerRef.current);
      tooltipTimerRef.current = null;
    }
    setTooltip(null);
  };

  useEffect(() => {
    if (!collapsed) {
      setFlyout(null);
      setTooltip(null);
    }
  }, [collapsed]);

  useEffect(() => {
    return () => {
      clearFlyoutTimer();
      if (tooltipTimerRef.current) window.clearTimeout(tooltipTimerRef.current);
    };
  }, []);

  function renderNavLink(
    item: SidebarEntry,
    { nested = false }: { nested?: boolean } = {},
  ): ReactNode {
    const Icon = item.icon;
    const isExternal = /^https?:\/\//i.test(item.to);
    const isPlanGated = Boolean(item.planHint);

    const baseClasses = `group relative flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark !min-h-0 ${
      nested ? "h-9 pl-2.5 pr-2.5 justify-between" : "h-10 px-3"
    } ${
      collapsed && !nested
        ? "justify-center px-0"
        : !nested
          ? "justify-between gap-3"
          : ""
    } ${
      item.active
        ? "bg-accent-green/10 text-white"
        : isPlanGated
          ? "text-slate-500 hover:bg-white/[0.05] hover:text-slate-200"
          : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
    }`;

    const inner = nested ? (
      <>
        <span className="truncate">{item.label}</span>
        <span className="flex items-center gap-1.5 shrink-0">
          {isPlanGated && (
            <span
              title={item.planHint}
              aria-label={item.planHint}
              className="text-amber-400/80"
            >
              <Lock size={11} />
            </span>
          )}
          <AttentionDot attention={item.attention} />
        </span>
      </>
    ) : (
      <>
        <span className="flex items-center gap-3 min-w-0">
          <Icon
            size={18}
            aria-hidden="true"
            className={`shrink-0 transition-colors duration-150 ${
              item.active
                ? "text-accent-green"
                : "text-slate-400 group-hover:text-slate-100"
            }`}
          />
          {!collapsed && (
            <span className="truncate transition-opacity duration-150">
              {item.label}
            </span>
          )}
        </span>
        {!collapsed && <AttentionDot attention={item.attention} />}
      </>
    );

    const commonProps = {
      "data-nav-active": item.active && (!nested || !collapsed) ? "true" : undefined,
      "aria-label": item.label,
      "aria-current": item.active ? ("page" as const) : undefined,
      title: isPlanGated ? `${item.label} · ${item.planHint}` : undefined,
      className: baseClasses,
      onMouseEnter:
        collapsed && !nested
          ? (e: React.MouseEvent<HTMLElement>) =>
              scheduleTooltip(item.label, e.currentTarget)
          : undefined,
      onMouseLeave: collapsed && !nested ? hideTooltip : undefined,
    };

    if (isExternal) {
      return (
        <a
          key={item.to}
          href={item.to}
          {...commonProps}
          onClick={() => onNavigate?.()}
        >
          {inner}
        </a>
      );
    }

    return (
      <Link
        key={item.to}
        to={item.to}
        {...commonProps}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          hideTooltip();
          onNavigate?.();
        }}
      >
        {inner}
      </Link>
    );
  }

  return (
    <aside
      aria-label="Navegación de Sentinel"
      className={`relative flex h-full shrink-0 flex-col border-r border-border-base bg-bg-dark transition-[width] duration-200 ease-out motion-reduce:transition-none ${
        collapsed ? "w-16" : "w-60"
      } ${className}`}
    >
      {/* Scrollable Navigation Body with subtle top/bottom fade masks */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {scrollFade.top && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-gradient-to-b from-bg-dark to-transparent"
          />
        )}

        <div
          ref={scrollRef}
          onScroll={updateScrollFade}
          className="sidebar-scroll flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-3"
        >
          <div ref={navContainerRef} className="relative">
            {/* Sliding active rail indicator (2.5px teal bar synced with active route) */}
            {indicator.visible && !collapsed && (
              <span
                aria-hidden="true"
                style={{
                  transform: `translateY(${indicator.top + 6}px)`,
                  height: `${Math.max(16, indicator.height - 12)}px`,
                }}
                className={`pointer-events-none absolute left-0 top-0 z-10 w-[2.5px] rounded-full bg-accent-green ${
                  indicator.animate
                    ? "transition-[transform,height] duration-200 ease-out motion-reduce:transition-none"
                    : ""
                }`}
              />
            )}

            {sections.map((section, sectionIdx) => (
              <section
                key={section.id || section.label || String(sectionIdx)}
                aria-label={section.label || section.id || "Navegación"}
                className={sectionIdx === 0 ? "" : "mt-4"}
              >
                {section.label && !collapsed && (
                  <h2 className="px-3 pb-1 text-xs font-normal text-text-dim/80 select-none">
                    {section.label}
                  </h2>
                )}

                {section.items && section.items.length > 0 && (
                  <div className="space-y-0.5">
                    {section.items.map((item) => renderNavLink(item))}
                  </div>
                )}

                {section.groups && section.groups.length > 0 && (
                  <div className="space-y-0.5">
                    {section.groups.map((group) => {
                      const GroupIcon = group.icon;
                      const hasActiveChild = group.items.some((i) => i.active);
                      const isExpanded = openGroupId === group.id;

                      if (collapsed) {
                        return (
                          <div key={group.id} className="relative">
                            <button
                              type="button"
                              aria-label={group.title}
                              aria-haspopup="menu"
                              aria-expanded={flyout?.group.id === group.id}
                              data-nav-active={
                                hasActiveChild ? "true" : undefined
                              }
                              onMouseEnter={(e) =>
                                openFlyout(group, e.currentTarget)
                              }
                              onMouseLeave={scheduleCloseFlyout}
                              onClick={(e) => {
                                if (flyout?.group.id === group.id) {
                                  setFlyout(null);
                                } else {
                                  openFlyout(group, e.currentTarget);
                                }
                              }}
                              className={`group relative flex h-10 w-full items-center justify-center rounded-lg transition-colors duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark cursor-pointer !min-h-0 ${
                                hasActiveChild
                                  ? "bg-accent-green/10 text-accent-green"
                                  : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                              }`}
                            >
                              <GroupIcon size={18} aria-hidden="true" />
                              {(group.attention?.critical ||
                                group.attention?.warning) ? (
                                <span
                                  className={`absolute right-2 top-2 h-2 w-2 rounded-full ${
                                    group.attention.critical > 0
                                      ? "bg-rose-500 animate-pulse motion-reduce:animate-none"
                                      : "bg-amber-400"
                                  }`}
                                />
                              ) : null}
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div key={group.id}>
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-controls={`sidebar-${group.id}`}
                            onClick={(e) => {
                              if (e.detail > 0) e.currentTarget.blur();
                              setOpenGroupId((prev) =>
                                prev === group.id ? null : group.id,
                              );
                            }}
                            className={`group flex h-10 w-full items-center justify-between rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark cursor-pointer !min-h-0 ${
                              hasActiveChild
                                ? "text-accent-green/90 hover:bg-white/[0.04]"
                                : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <GroupIcon
                                size={18}
                                aria-hidden="true"
                                className={`shrink-0 transition-colors duration-150 ${
                                  hasActiveChild
                                    ? "text-accent-green"
                                    : "text-slate-400 group-hover:text-slate-100"
                                }`}
                              />
                              <span className="truncate">{group.title}</span>
                            </span>
                            <span className="flex items-center gap-2 shrink-0">
                              <AttentionDot attention={group.attention} />
                              <ChevronDown
                                size={14}
                                aria-hidden="true"
                                className={`text-text-dim transition-transform duration-200 ease-out motion-reduce:transition-none ${
                                  isExpanded ? "rotate-180" : "rotate-0"
                                }`}
                              />
                            </span>
                          </button>

                          {/* Animated Accordion Body (vertical line passes through parent icon center at x=21px; labels align at x=42px) */}
                          <div
                            id={`sidebar-${group.id}`}
                            className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                              isExpanded
                                ? "grid-rows-[1fr] opacity-100"
                                : "grid-rows-[0fr] opacity-0 pointer-events-none"
                            }`}
                          >
                            <div className="overflow-hidden">
                              <div className="ml-[21px] mt-0.5 mb-1 border-l border-border-base/55 pl-[11px] space-y-0.5">
                                {group.items.map((item) =>
                                  renderNavLink(item, { nested: true }),
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>

        {scrollFade.bottom && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-bg-dark to-transparent"
          />
        )}
      </div>

      {/* Footer: Organization + Plan + Real Usage + 32px Collapse Button */}
      <div className="shrink-0 border-t border-border-base/70 px-2.5 py-2.5">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                onToggle();
              }}
              onMouseEnter={(e) =>
                scheduleTooltip("Expandir menú lateral", e.currentTarget)
              }
              onMouseLeave={hideTooltip}
              aria-label="Expandir menú lateral"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-base bg-bg-card text-slate-400 hover:bg-white/[0.06] hover:text-white transition-colors duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark cursor-pointer !min-h-0 !min-w-0"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-0 flex-1">
              {footerMeta ? (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="text-xs font-medium text-text-main truncate"
                      title={footerMeta.organizationName}
                    >
                      {footerMeta.organizationName}
                    </span>
                    <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
                      {footerMeta.planName}
                    </span>
                  </div>
                  {(footerMeta.usageText || footerMeta.showUpgrade) && (
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-dim truncate">
                      {footerMeta.usageText && (
                        <span className="truncate">{footerMeta.usageText}</span>
                      )}
                      {footerMeta.usageText && footerMeta.showUpgrade && (
                        <span aria-hidden="true">·</span>
                      )}
                      {footerMeta.showUpgrade && (
                        <Link
                          to="/organization"
                          onClick={() => onNavigate?.()}
                          className="shrink-0 text-accent-green hover:underline font-medium"
                        >
                          Mejorar plan
                        </Link>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <span className="text-xs text-text-dim">{footer}</span>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                onToggle();
              }}
              title="Contraer menú lateral"
              aria-label="Contraer menú lateral"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-base/80 bg-bg-card/80 text-slate-400 hover:bg-white/[0.06] hover:text-white transition-colors duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-green focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark cursor-pointer !min-h-0 !min-w-0"
            >
              <ChevronLeft size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Collapsed Portals */}
      {collapsed && tooltip && (
        <CollapsedTooltip label={tooltip.label} anchorRect={tooltip.rect} />
      )}
      {collapsed && flyout && (
        <CollapsedGroupFlyout
          group={flyout.group}
          anchorRect={flyout.rect}
          onEnter={clearFlyoutTimer}
          onLeave={scheduleCloseFlyout}
          onNavigate={() => {
            setFlyout(null);
            onNavigate?.();
          }}
        />
      )}
    </aside>
  );
}
