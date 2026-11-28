import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import type {
  DashboardAttentionItem,
  DashboardModuleKey,
} from "../../types/dashboard";
import { formatRelativeSince } from "./DashboardHeader";

const MODULE_CHIP_LABEL: Record<DashboardModuleKey | "incident", string> = {
  uptime: "Uptime",
  api: "API",
  ssl: "SSL",
  dns: "DNS",
  domain: "Dominios",
  security: "Cabeceras",
  guardian: "Guardianes",
  incident: "Incidente",
};

const SEVERITY_ORDER: Record<DashboardAttentionItem["state"], number> = {
  down: 0,
  degraded: 1,
  no_data: 2,
  maintenance: 3,
  paused: 4,
  healthy: 5,
};

const INITIAL_VISIBLE = 7;

interface AttentionSiteGroup {
  key: string;
  host: string | null;
  items: DashboardAttentionItem[];
  worstState: DashboardAttentionItem["state"];
}

interface DashboardAttentionListProps {
  items: DashboardAttentionItem[];
  activeModule: DashboardModuleKey | null;
  activeModuleLabel: string | null;
  onClearModule: () => void;
  totalResources: number;
  lastCheckAt: number | null;
  canManage: boolean;
  pendingKey: string | null;
  onScan: (item: DashboardAttentionItem) => void;
  onAcknowledge: (item: DashboardAttentionItem) => void;
  onOpenIncident: (item: DashboardAttentionItem) => void;
}

export default function DashboardAttentionList({
  items,
  activeModule,
  activeModuleLabel,
  onClearModule,
  totalResources,
  lastCheckAt,
  canManage,
  pendingKey,
  onScan,
  onAcknowledge,
  onOpenIncident,
}: DashboardAttentionListProps) {
  const navigate = useNavigate();
  const [showAll, setShowAll] = useState(false);
  const [expandedHosts, setExpandedHosts] = useState<Record<string, boolean>>(
    {},
  );

  // Group items sharing the same normalized site host (e.g. gctorque.com)
  const groups = useMemo<AttentionSiteGroup[]>(() => {
    const byKey = new Map<string, AttentionSiteGroup>();
    const ordered: AttentionSiteGroup[] = [];

    for (const item of items) {
      const host = (item.host || "").trim().toLowerCase();
      const key = host ? `host:${host}` : `item:${item.module}:${item.id}`;
      let grp = byKey.get(key);
      if (!grp) {
        grp = {
          key,
          host: host || null,
          items: [],
          worstState: item.state,
        };
        byKey.set(key, grp);
        ordered.push(grp);
      }
      grp.items.push(item);
      if (SEVERITY_ORDER[item.state] < SEVERITY_ORDER[grp.worstState]) {
        grp.worstState = item.state;
      }
    }

    for (const grp of ordered) {
      grp.items.sort(
        (a, b) => SEVERITY_ORDER[a.state] - SEVERITY_ORDER[b.state],
      );
    }

    ordered.sort((a, b) => {
      const sevDiff =
        SEVERITY_ORDER[a.worstState] - SEVERITY_ORDER[b.worstState];
      if (sevDiff !== 0) return sevDiff;
      return b.items.length - a.items.length;
    });
    return ordered;
  }, [items]);

  const visibleGroups = showAll ? groups : groups.slice(0, INITIAL_VISIBLE);
  const hiddenGroupsCount = Math.max(0, groups.length - INITIAL_VISIBLE);

  const toggleHost = (key: string) => {
    setExpandedHosts((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderStateIcon = (state: DashboardAttentionItem["state"]) => {
    if (state === "down") {
      return <XCircle size={15} className="text-rose-400 shrink-0" />;
    }
    if (state === "degraded") {
      return <AlertTriangle size={15} className="text-amber-400 shrink-0" />;
    }
    return <HelpCircle size={15} className="text-slate-400 shrink-0" />;
  };

  const renderActionButtons = (
    item: DashboardAttentionItem,
    alwaysSubtle = false,
  ) => {
    if (!canManage) return null;
    const rowKey = `${item.module}:${item.id}`;
    const isBusy = pendingKey === rowKey;
    const canAck =
      !item.acknowledged &&
      Boolean(item.alert_id || item.incident_id || item.module === "domain");
    const canIncident =
      !item.incident_id &&
      (item.state === "down" || item.state === "degraded");

    if (!item.can_scan && !canAck && !canIncident) return null;

    return (
      <div
        className={`flex items-center gap-1 shrink-0 transition-opacity ${
          alwaysSubtle
            ? "opacity-75 group-hover:opacity-100 group-focus-within:opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {item.can_scan && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onScan(item)}
            title="Comprobar ahora"
            aria-label={`Comprobar ${item.name} ahora`}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-border-base bg-bg-dark text-[11px] text-text-muted hover:text-accent-green hover:border-accent-green/50 disabled:opacity-50 transition-colors cursor-pointer !min-h-0"
          >
            <RefreshCw size={11} className={isBusy ? "animate-spin" : ""} />
            <span className="hidden xl:inline">Comprobar</span>
          </button>
        )}

        {canAck && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onAcknowledge(item)}
            title="Reconocer"
            aria-label={`Reconocer ${item.name}`}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-border-base bg-bg-dark text-[11px] text-text-muted hover:text-amber-300 hover:border-amber-500/40 disabled:opacity-50 transition-colors cursor-pointer !min-h-0"
          >
            <Check size={11} />
            <span>Reconocer</span>
          </button>
        )}

        {canIncident && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onOpenIncident(item)}
            title="Abrir incidente"
            aria-label={`Abrir incidente para ${item.name}`}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 transition-colors cursor-pointer !min-h-0"
          >
            <AlertOctagon size={11} />
            <span>Abrir incidente</span>
          </button>
        )}
      </div>
    );
  };

  const renderSingleRow = (item: DashboardAttentionItem, nested = false) => {
    const rowKey = `${item.module}:${item.id}`;

    const sinceLabel = item.state_since
      ? `desde hace ${formatRelativeSince(item.state_since)}`
      : (item.is_stale || item.state === "no_data") && item.last_check_at
        ? `último chequeo hace ${formatRelativeSince(item.last_check_at)}`
        : null;

    const detailParts = [
      item.state_reason,
      sinceLabel,
      item.acknowledged
        ? item.acknowledged_by
          ? `reconocido por ${item.acknowledged_by}`
          : "reconocido"
        : null,
    ].filter(Boolean);

    return (
      <div
        key={rowKey}
        role="button"
        tabIndex={0}
        onClick={() => navigate(item.link)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            navigate(item.link);
          }
        }}
        className={`group flex items-center justify-between gap-3 hover:bg-bg-card-hover/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-green/60 transition-colors cursor-pointer ${
          nested
            ? "pl-9 pr-4 py-2 min-h-[48px] bg-bg-dark/35"
            : "px-4 py-2.5 min-h-[56px]"
        } ${item.acknowledged ? "opacity-65" : ""}`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="mt-0.5">{renderStateIcon(item.state)}</div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className="text-xs font-sans font-semibold text-text-main truncate max-w-[260px] sm:max-w-[340px]">
                {item.name}
              </span>

              <span className="text-[10px] px-1.5 py-px rounded border border-border-base/80 bg-bg-dark/80 text-text-dim shrink-0">
                {MODULE_CHIP_LABEL[item.module]}
              </span>

              {item.incident_id && (
                <Link
                  to={`/incidents?id=${item.incident_id}`}
                  onClick={(e) => e.stopPropagation()}
                  title={item.incident_title ?? "Ver incidente"}
                  className="text-[10px] px-1.5 py-px rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors shrink-0"
                >
                  Incidente ·{" "}
                  {item.incident_origin === "manual" ? "manual" : "automático"}
                </Link>
              )}
            </div>

            <p
              className="text-[11px] text-text-muted truncate"
              title={detailParts.join(" · ")}
            >
              {detailParts.join(" · ")}
            </p>
          </div>
        </div>

        {renderActionButtons(item, nested)}
      </div>
    );
  };

  return (
    <section
      aria-label="Necesita atención"
      className="rounded-2xl border border-border-base bg-bg-card overflow-hidden flex flex-col"
    >
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-border-base/70 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-semibold text-text-main">
            Necesita atención
          </h2>
          {items.length > 0 && (
            <span className="font-mono text-[11px] text-text-dim tabular-nums">
              {groups.length} {groups.length === 1 ? "sitio" : "sitios"} ·{" "}
              {items.length}{" "}
              {items.length === 1 ? "problema" : "problemas"}
            </span>
          )}
        </div>

        {activeModule && activeModuleLabel && (
          <button
            type="button"
            onClick={onClearModule}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-accent-green/40 bg-accent-green/10 text-[11px] text-accent-green hover:bg-accent-green/20 transition-colors cursor-pointer !min-h-0"
          >
            <span>Filtrando: {activeModuleLabel}</span>
            <X size={11} />
          </button>
        )}
      </div>

      {/* Body */}
      {items.length === 0 ? (
        <div className="px-4 py-5 flex items-center justify-between gap-3 flex-wrap text-xs">
          {activeModule && activeModuleLabel ? (
            <>
              <span className="inline-flex items-center gap-2 text-text-muted">
                <CheckCircle2
                  size={15}
                  className="text-emerald-400/90 shrink-0"
                />
                <span>
                  Sin elementos que requieran atención en {activeModuleLabel}
                </span>
              </span>
              <button
                type="button"
                onClick={onClearModule}
                className="text-accent-green hover:underline font-medium cursor-pointer !min-h-0"
              >
                Ver todos los módulos
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-2 text-emerald-400/90 font-medium">
              <CheckCircle2 size={15} className="shrink-0" />
              <span>
                Todo operativo · {totalResources}{" "}
                {totalResources === 1 ? "recurso" : "recursos"}
                {lastCheckAt
                  ? ` · último chequeo hace ${formatRelativeSince(lastCheckAt)}`
                  : ""}
              </span>
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="divide-y divide-border-base/50">
            {visibleGroups.map((grp) => {
              if (grp.items.length === 1 || !grp.host) {
                return renderSingleRow(grp.items[0], false);
              }

              const isExpanded = Boolean(expandedHosts[grp.key]);
              const lead = grp.items[0];
              const extraCount = grp.items.length - 1;
              const uniqueModules = Array.from(
                new Set(grp.items.map((it) => it.module)),
              );
              const incidentItem = grp.items.find((it) => it.incident_id);

              // Collapsed summary shows ONLY the worst cause (+ its own duration) and "+N más"
              const leadSince = lead.state_since
                ? `desde hace ${formatRelativeSince(lead.state_since)}`
                : null;
              const summaryParts = [
                `${MODULE_CHIP_LABEL[lead.module]}: ${lead.state_reason}`,
                leadSince,
                extraCount > 0 ? `+${extraCount} más` : null,
              ].filter(Boolean);

              return (
                <div key={grp.key}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleHost(grp.key)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleHost(grp.key);
                      }
                    }}
                    className="group w-full text-left px-4 py-2.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-bg-card-hover/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-green/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="mt-0.5 flex items-center gap-1">
                        {isExpanded ? (
                          <ChevronDown
                            size={13}
                            className="text-text-dim shrink-0"
                          />
                        ) : (
                          <ChevronRight
                            size={13}
                            className="text-text-dim shrink-0"
                          />
                        )}
                        {renderStateIcon(grp.worstState)}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="text-xs font-sans font-semibold text-text-main truncate">
                            {grp.host}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-px rounded bg-bg-dark border border-border-base text-text-muted shrink-0">
                            {grp.items.length} problemas
                          </span>

                          {uniqueModules.map((modKey) => (
                            <span
                              key={modKey}
                              className="text-[10px] px-1.5 py-px rounded border border-border-base/80 bg-bg-dark/80 text-text-dim shrink-0"
                            >
                              {MODULE_CHIP_LABEL[modKey]}
                            </span>
                          ))}

                          {incidentItem?.incident_id && (
                            <Link
                              to={`/incidents?id=${incidentItem.incident_id}`}
                              onClick={(e) => e.stopPropagation()}
                              title={incidentItem.incident_title ?? "Ver incidente"}
                              className="text-[10px] px-1.5 py-px rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors shrink-0"
                            >
                              Incidente ·{" "}
                              {incidentItem.incident_origin === "manual"
                                ? "manual"
                                : "automático"}
                            </Link>
                          )}
                        </div>

                        <p
                          className="text-[11px] text-text-muted truncate"
                          title={summaryParts.join(" · ")}
                        >
                          {summaryParts.join(" · ")}
                        </p>
                      </div>
                    </div>

                    {/* Quick actions on lead item visible on hover */}
                    {renderActionButtons(lead, false)}
                  </div>

                  {isExpanded && (
                    <div className="divide-y divide-border-base/40 border-t border-border-base/50">
                      {grp.items.map((child) => renderSingleRow(child, true))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {hiddenGroupsCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="w-full px-4 py-2 border-t border-border-base/60 text-xs font-medium text-text-muted hover:text-accent-green hover:bg-bg-card-hover/40 transition-colors cursor-pointer !min-h-0"
            >
              {showAll ? "Mostrar menos" : `Ver todos (${groups.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
