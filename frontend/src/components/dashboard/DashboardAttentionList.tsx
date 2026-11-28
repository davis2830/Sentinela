import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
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

const INITIAL_VISIBLE = 7;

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
  const [expanded, setExpanded] = useState(false);

  const visibleItems = expanded ? items : items.slice(0, INITIAL_VISIBLE);
  const hiddenCount = Math.max(0, items.length - INITIAL_VISIBLE);

  const renderStateIcon = (state: DashboardAttentionItem["state"]) => {
    if (state === "down") {
      return <XCircle size={15} className="text-rose-400 shrink-0" />;
    }
    if (state === "degraded") {
      return <AlertTriangle size={15} className="text-amber-400 shrink-0" />;
    }
    return <HelpCircle size={15} className="text-slate-400 shrink-0" />;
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
            <span className="font-mono text-[11px] px-1.5 py-px rounded-full bg-bg-dark border border-border-base text-text-muted tabular-nums">
              {items.length}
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
        <div className="px-4 py-6 flex items-center justify-between gap-3 flex-wrap text-xs">
          {activeModule && activeModuleLabel ? (
            <>
              <span className="inline-flex items-center gap-2 text-text-muted">
                <CheckCircle2 size={15} className="text-emerald-400/90 shrink-0" />
                <span>Sin elementos que requieran atención en {activeModuleLabel}</span>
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
            {visibleItems.map((item) => {
              const rowKey = `${item.module}:${item.id}`;
              const isBusy = pendingKey === rowKey;
              const groupCount = item.group_count ?? 1;
              const canAck =
                canManage &&
                !item.acknowledged &&
                Boolean(
                  item.alert_id ||
                    item.incident_id ||
                    item.module === "domain",
                );
              const canIncident =
                canManage &&
                !item.incident_id &&
                (item.state === "down" || item.state === "degraded");

              const sinceLabel = item.state_since
                ? `desde hace ${formatRelativeSince(item.state_since)}`
                : item.last_check_at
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
                  className={`group px-4 py-2.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-bg-card-hover/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-green/60 transition-colors cursor-pointer ${
                    item.acknowledged ? "opacity-65" : ""
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5">{renderStateIcon(item.state)}</div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {/* Line 1: name + optional group count + neutral module chip + incident chip */}
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="text-xs font-medium text-text-main truncate max-w-[260px] sm:max-w-[340px]">
                          {item.name}
                        </span>

                        {groupCount > 1 && (
                          <span
                            title={(item.grouped_names ?? []).join("\n")}
                            className="font-mono text-[10px] px-1.5 py-px rounded bg-bg-dark border border-border-base text-text-muted shrink-0"
                          >
                            ×{groupCount}
                          </span>
                        )}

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
                            {item.incident_origin === "manual"
                              ? "manual"
                              : "automático"}
                          </Link>
                        )}
                      </div>

                      {/* Line 2: short reason + real duration + ack */}
                      <p
                        className="text-[11px] text-text-muted truncate"
                        title={detailParts.join(" · ")}
                      >
                        {detailParts.join(" · ")}
                      </p>
                    </div>
                  </div>

                  {/* Row actions: visible on hover, focus-within, or touch */}
                  {canManage && (
                    <div
                      className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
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
                          <RefreshCw
                            size={11}
                            className={isBusy ? "animate-spin" : ""}
                          />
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
                          <span className="hidden xl:inline">Reconocer</span>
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
                          <span className="hidden xl:inline">Incidente</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="w-full px-4 py-2 border-t border-border-base/60 text-xs font-medium text-text-muted hover:text-accent-green hover:bg-bg-card-hover/40 transition-colors cursor-pointer !min-h-0"
            >
              {expanded ? "Mostrar menos" : `Ver todos (${items.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
