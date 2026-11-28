import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  BellOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  DashboardAttentionItem,
  DashboardFilterState,
  DashboardHealthFilter,
} from "../../utils/dashboardModel";
import { dashboardModuleMeta } from "../../utils/dashboardModel";

interface NOCOperationalInboxProps {
  items: DashboardAttentionItem[];
  total: number;
  filters: DashboardFilterState;
  loading: boolean;
  partialError: boolean;
  canManage: boolean;
  pendingKey: string | null;
  onViewChange: (view: DashboardFilterState["view"]) => void;
  onClearHealth: () => void;
  onClearModule: () => void;
  onSelect: (item: DashboardAttentionItem) => void;
  onScan: (item: DashboardAttentionItem) => void;
  onAcknowledge: (item: DashboardAttentionItem) => void;
  onSnooze: (item: DashboardAttentionItem) => void;
  onCreateIncident: (item: DashboardAttentionItem) => void;
  onNavigate: (path: string) => void;
}

const healthLabels: Record<DashboardHealthFilter, string> = {
  healthy: "Saludable",
  degraded: "Degradado",
  down: "Caído",
  unknown: "Sin datos",
};

function formatDuration(timestamp: number | null, prefix: "desde hace" | "hace"): string {
  if (!timestamp) return "sin medición";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) {
    return prefix === "desde hace" ? "desde hace <1 min" : "recién";
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${prefix} ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${prefix} ${hours} h`;
  return `${prefix} ${Math.floor(hours / 24)} d`;
}

type InboxEntry =
  | { kind: "single"; item: DashboardAttentionItem }
  | {
      kind: "group";
      groupKey: string;
      label: string;
      chipLabel: string;
      severity: DashboardAttentionItem["severity"];
      items: DashboardAttentionItem[];
    };

function NOCOperationalInbox({
  items,
  total,
  filters,
  loading,
  partialError,
  canManage,
  pendingKey,
  onViewChange,
  onClearHealth,
  onClearModule,
  onSelect,
  onScan,
  onAcknowledge,
  onSnooze,
  onCreateIncident,
  onNavigate,
}: NOCOperationalInboxProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {},
  );
  const [showAll, setShowAll] = useState(false);

  const entries = useMemo<InboxEntry[]>(() => {
    const shouldGroup =
      filters.view === "attention" && !filters.module && items.length >= 6;
    if (!shouldGroup) {
      return items.map((item) => ({ kind: "single", item }));
    }

    // Group >=3 identical-module critical/warning items (e.g. "3 endpoints API fallando")
    const buckets = new Map<string, DashboardAttentionItem[]>();
    for (const item of items) {
      const k = `${item.module}:${item.severity}`;
      const list = buckets.get(k) || [];
      list.push(item);
      buckets.set(k, list);
    }

    const emittedGroups = new Set<string>();
    const result: InboxEntry[] = [];
    for (const item of items) {
      const k = `${item.module}:${item.severity}`;
      const groupItems = buckets.get(k)!;
      if (
        groupItems.length >= 3 &&
        (item.module === "api" || item.module === "monitoring")
      ) {
        if (!emittedGroups.has(k)) {
          emittedGroups.add(k);
          const subject =
            item.module === "api"
              ? `${groupItems.length} endpoints API`
              : `${groupItems.length} monitores Uptime`;
          const verb =
            item.severity === "critical" ? "fallando" : "degradados";
          result.push({
            kind: "group",
            groupKey: k,
            label: `${subject} ${verb}`,
            chipLabel: item.chipLabel,
            severity: item.severity,
            items: groupItems,
          });
        }
      } else {
        result.push({ kind: "single", item });
      }
    }
    return result;
  }, [items, filters.view, filters.module]);

  const visibleEntries = showAll ? entries : entries.slice(0, 12);

  const renderRow = (item: DashboardAttentionItem, nested = false) => {
    const isBusy = pendingKey === item.key;
    const isProblem = item.severity === "critical" || item.severity === "warning";
    const dotClass =
      item.severity === "critical"
        ? "bg-rose-400"
        : item.severity === "warning"
          ? "bg-amber-400"
          : item.severity === "healthy"
            ? "bg-emerald-400"
            : "bg-slate-500";
    const borderHoverClass =
      item.severity === "critical"
        ? "border-rose-500/25 hover:border-rose-400/55 bg-rose-500/[0.04]"
        : item.severity === "warning"
          ? "border-amber-500/25 hover:border-amber-400/55 bg-amber-500/[0.03]"
          : "border-border-base/60 hover:border-border-accent bg-bg-dark/40";

    const canAckOrSnooze =
      canManage && (item.type === "alert" || Boolean(item.linkedAlertId));
    const canOpenIncident =
      canManage && item.type !== "incident" && !item.linkedIncidentId;

    return (
      <div
        key={item.key}
        data-testid="dashboard-attention-item"
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onSelect(item);
          }
        }}
        className={`group relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors cursor-pointer ${borderHoverClass} ${
          nested ? "ml-4" : ""
        }`}
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          {/* Line 1: severity dot + name + neutral module chip */}
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`}
              aria-hidden="true"
            />
            <span className="truncate text-xs font-semibold text-text-main group-hover:text-accent-green transition-colors">
              {item.title}
            </span>
            <span className="shrink-0 rounded-md border border-border-base/80 bg-bg-dark/80 px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
              {item.chipLabel}
            </span>
            {item.linkedIncidentId && item.type !== "incident" && (
              <span className="shrink-0 rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
                Incidente
              </span>
            )}
          </div>

          {/* Line 2: short reason + duration in gray */}
          <div className="flex items-center gap-1.5 pl-4 text-[11px] min-w-0">
            <span
              className={`truncate ${
                item.severity === "critical"
                  ? "text-rose-300"
                  : item.severity === "warning"
                    ? "text-amber-300"
                    : "text-text-muted"
              }`}
            >
              {item.reason}
            </span>
            <span className="text-text-dim shrink-0">·</span>
            <span className="font-mono text-text-dim shrink-0 tabular-nums">
              {isProblem
                ? formatDuration(item.sinceAt ?? item.occurredAt, "desde hace")
                : formatDuration(item.occurredAt, "hace")}
            </span>
          </div>
        </div>

        {/* Hover / focus actions */}
        <div
          className="flex items-center gap-0.5 shrink-0 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          {canManage && item.canScan && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onScan(item)}
              title="Comprobar ahora"
              aria-label={`Comprobar ahora ${item.title}`}
              className="p-1.5 rounded-lg text-text-dim hover:text-accent-green hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 !min-h-0 !min-w-0"
            >
              {isBusy ? (
                <Loader2 size={13} className="animate-spin text-accent-green" />
              ) : (
                <RefreshCw size={13} />
              )}
            </button>
          )}

          {canAckOrSnooze && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onAcknowledge(item)}
                title="Reconocer alerta"
                aria-label={`Reconocer ${item.title}`}
                className="p-1.5 rounded-lg text-text-dim hover:text-emerald-400 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 !min-h-0 !min-w-0"
              >
                <Check size={13} />
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onSnooze(item)}
                title="Silenciar alerta 1 h"
                aria-label={`Silenciar 1 hora ${item.title}`}
                className="p-1.5 rounded-lg text-text-dim hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 !min-h-0 !min-w-0"
              >
                <BellOff size={13} />
              </button>
            </>
          )}

          {canOpenIncident && isProblem && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onCreateIncident(item)}
              title="Abrir incidente"
              aria-label={`Abrir incidente para ${item.title}`}
              className="p-1.5 rounded-lg text-text-dim hover:text-rose-400 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 !min-h-0 !min-w-0"
            >
              <AlertOctagon size={13} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate(item.detailPath)}
            title={`Abrir en ${item.moduleLabel}`}
            aria-label={`Abrir ${item.title} en ${item.moduleLabel}`}
            className="p-1.5 rounded-lg text-text-dim hover:text-text-main hover:bg-white/10 transition-colors cursor-pointer !min-h-0 !min-w-0"
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      id="dashboard-inbox"
      style={{ scrollMarginTop: 80 }}
      className="bg-bg-card border border-border-base rounded-2xl p-4 sm:p-5 shadow-sm h-full flex flex-col"
      data-testid="dashboard-attention-inbox"
    >
      <div className="flex flex-col gap-2.5 mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-400 shrink-0" />
            <h3 className="text-sm font-semibold text-text-main">
              Necesita atención
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-bg-dark border border-border-base text-text-muted tabular-nums">
              {total}
            </span>
          </div>

          <div className="flex rounded-lg border border-border-base bg-bg-dark p-0.5">
            {(["attention", "all"] as const).map((view) => (
              <button
                key={view}
                type="button"
                data-testid={`dashboard-view-${view}`}
                onClick={() => onViewChange(view)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                  filters.view === view
                    ? "bg-bg-card text-text-main shadow-sm"
                    : "text-text-dim hover:text-text-main"
                }`}
              >
                {view === "attention" ? "Atención" : "Todos"}
              </button>
            ))}
          </div>
        </div>

        {(filters.health || filters.module) && (
          <div
            className="flex flex-wrap items-center gap-2"
            data-testid="dashboard-filter-chips"
          >
            <span className="text-[11px] text-text-dim">Filtrando:</span>
            {filters.module && (
              <button
                type="button"
                onClick={onClearModule}
                className="inline-flex items-center gap-1 rounded-full border border-accent-green/35 bg-accent-green/10 px-2.5 py-0.5 text-xs font-medium text-accent-green hover:bg-accent-green/15 cursor-pointer !min-h-0"
              >
                <span>{dashboardModuleMeta[filters.module].label}</span>
                <X size={11} />
              </button>
            )}
            {filters.health && (
              <button
                type="button"
                onClick={onClearHealth}
                className="inline-flex items-center gap-1 rounded-full border border-border-accent bg-bg-dark px-2.5 py-0.5 text-xs text-text-main cursor-pointer !min-h-0"
              >
                <span>{healthLabels[filters.health]}</span>
                <X size={11} />
              </button>
            )}
          </div>
        )}
      </div>

      {partialError && (
        <div className="mb-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
          Algunos módulos no respondieron; se muestran solo los datos disponibles.
        </div>
      )}

      {loading ? (
        <div className="space-y-1.5" aria-label="Cargando bandeja">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-14 rounded-xl bg-bg-dark/70 animate-pulse border border-border-base/40"
            />
          ))}
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className="flex-1 min-h-40 flex flex-col items-center justify-center text-center px-4 py-6">
          <CheckCircle2 size={26} className="text-emerald-400 mb-2" />
          <p className="text-xs font-semibold text-text-main">
            {filters.view === "attention" && !filters.module && !filters.health
              ? "Sin elementos pendientes de atención"
              : "No hay elementos para estos filtros"}
          </p>
          <p className="text-[11px] text-text-dim mt-1">
            {filters.module || filters.health
              ? "Retira el filtro activo o cambia a la vista Todos."
              : "Todos los recursos monitoreados están en estado saludable."}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {visibleEntries.map((entry) => {
            if (entry.kind === "single") {
              return renderRow(entry.item);
            }
            const isExpanded = Boolean(expandedGroups[entry.groupKey]);
            const dotClass =
              entry.severity === "critical" ? "bg-rose-400" : "bg-amber-400";
            return (
              <div key={entry.groupKey} className="space-y-1">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedGroups((prev) => ({
                      ...prev,
                      [entry.groupKey]: !prev[entry.groupKey],
                    }))
                  }
                  className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer !min-h-0 ${
                    entry.severity === "critical"
                      ? "border-rose-500/30 bg-rose-500/[0.06] hover:border-rose-400/60"
                      : "border-amber-500/30 bg-amber-500/[0.05] hover:border-amber-400/60"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
                    <span className="text-xs font-semibold text-text-main truncate">
                      {entry.label}
                    </span>
                    <span className="shrink-0 rounded-md border border-border-base/80 bg-bg-dark/80 px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
                      {entry.chipLabel}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-text-dim shrink-0">
                    <span>{isExpanded ? "Ocultar" : "Ver detalle"}</span>
                    {isExpanded ? (
                      <ChevronDown size={13} />
                    ) : (
                      <ChevronRight size={13} />
                    )}
                  </span>
                </button>
                {isExpanded &&
                  entry.items.map((child) => renderRow(child, true))}
              </div>
            );
          })}
        </div>
      )}

      {entries.length > 12 && (
        <div className="mt-3 pt-2 border-t border-border-base/50 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-xs font-medium text-accent-green hover:underline cursor-pointer !min-h-0"
          >
            {showAll
              ? "Mostrar menos"
              : `Ver los ${entries.length} elementos`}
          </button>
        </div>
      )}
    </section>
  );
}

export default React.memo(NOCOperationalInbox);
