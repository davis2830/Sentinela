import {
  AlertTriangle,
  Check,
  CheckCircle2,
  HelpCircle,
  PauseCircle,
  Pencil,
  Plug,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import type { APICheckRecentResult, APICheckTarget } from "../../types/api_checks";
import AdminButton from "../common/AdminButton";
import { TargetEnabledSwitch } from "../monitoring/TargetTableControls";
import {
  formatAlertFailureProgress,
  formatApiInterval,
  formatResultStatusEs,
  getAPICheckHealthState,
  getApiFailureReason,
  getLatencyOwnColor,
  getSchemaContractSummary,
  isAPICheckStale,
  stripProtocol,
  type APICheckDensity,
} from "./useAPIChecks";

export interface APICheckCardProps {
  target: APICheckTarget;
  density?: APICheckDensity;
  isSelected: boolean;
  hasAnySelection: boolean;
  isScanning: boolean;
  onToggleSelect: (target: APICheckTarget) => void;
  onSelect: (target: APICheckTarget) => void;
  onScan: (target: APICheckTarget) => void;
  onToggle: (target: APICheckTarget) => void;
  onEdit: (target: APICheckTarget) => void;
  onDelete: (target: APICheckTarget) => void;
}

function getBarColor(status: string): string {
  const s = status.toLowerCase();
  if (s === "pass") return "bg-ok hover:bg-ok";
  if (s === "slow" || s === "rate_limited") return "bg-warn hover:bg-warn";
  if (s === "fail" || s === "error") return "bg-down hover:bg-down";
  return "bg-bg/50 border border-border/75";
}

function formatBarTooltip(item: APICheckRecentResult): string {
  const timeStr = item.checked_at
    ? new Date(item.checked_at).toLocaleTimeString("es-ES", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "Sin hora";
  const parts = [timeStr, formatResultStatusEs(item.status)];
  if (item.http_status != null) parts.push(`HTTP ${item.http_status}`);
  if (item.response_time_ms != null) {
    parts.push(`${Math.round(item.response_time_ms)} ms`);
  }
  if (item.reason) parts.push(item.reason);
  return parts.join(" · ");
}

/**
 * API Check card homologated 1:1 with Uptime TargetCard:
 * - Row 1: Status icon <-> Checkbox + Name + Hover action pill + Enabled switch
 * - Row 2: Stripped host/path aligned under Name
 * - Row 3: Failure/slow diagnostic OR 24h uptime + schema contract
 * - Row 4: Large latency (or status) left + clean METHOD badge right
 * - Row 5: Full-width slim segmented history bar
 */
export default function APICheckCard({
  target,
  density = "comfortable",
  isSelected,
  hasAnySelection,
  isScanning,
  onToggleSelect,
  onSelect,
  onScan,
  onToggle,
  onEdit,
  onDelete,
}: APICheckCardProps) {
  const isCompact = density === "compact";
  const stale = isAPICheckStale(target);
  const state = getAPICheckHealthState(target);
  const isPaused = state === "paused";
  const isFail = state === "fail";
  const isWarn = state === "slow" || state === "rate_limited" || state === "stale";
  const isPass = state === "pass";
  const forceCheckbox = isSelected || hasAnySelection;

  const failureReason = getApiFailureReason(target);
  const schemaSummary = getSchemaContractSummary(target);
  const failureProgress = formatAlertFailureProgress(target);
  const latency = target.last_response_time_ms;
  const maxLatency = target.expected_response_time_ms;
  const cleanUrl = stripProtocol(target.url);

  const uptimePct = target.uptime_24h ?? null;
  const uptimeDisplay =
    uptimePct !== null
      ? `${uptimePct % 1 === 0 ? uptimePct.toFixed(0) : uptimePct.toFixed(1)} %`
      : null;
  const uptimeColorClass =
    uptimePct == null
      ? "text-muted"
      : uptimePct >= 99
        ? "text-ok/90"
        : uptimePct >= 95
          ? "text-warn"
          : "text-down";

  const slotCount = isCompact ? 14 : 16;
  const recent = (target.recent_results || []).slice(-slotCount);
  const emptyCount = Math.max(0, slotCount - recent.length);

  // Neutral border on Pass; colored border ONLY on Fail (red) and Slow/429/Stale (amber); muted on Paused
  const cardSurfaceClass = isSelected
    ? "border-accent bg-accent/5 ring-2 ring-accent/30"
    : isPaused
      ? "bg-surface/60 border-border/60 hover:bg-surface/85 hover:border-border"
      : isFail
        ? "bg-down/10 border-down/45 hover:bg-down/15 hover:border-down/70"
        : isWarn
          ? "bg-surface border-warn/40 hover:border-warn/70"
          : "bg-surface border-border/80 hover:border-muted/60";

  const renderStatusIcon = (size: number) => {
    if (isPaused) {
      return (
        <PauseCircle
          size={size}
          className="text-muted shrink-0"
          aria-label="Pausado"
        />
      );
    }
    if (isFail) {
      return (
        <XCircle
          size={size}
          className="text-down shrink-0"
          aria-label="Con fallo"
        />
      );
    }
    if (isWarn) {
      return (
        <AlertTriangle
          size={size}
          className="text-warn shrink-0"
          aria-label={stale ? "Sin actualizar" : state === "rate_limited" ? "Limitado" : "Lento"}
        />
      );
    }
    if (isPass) {
      return (
        <CheckCircle2
          size={size}
          className="text-ok shrink-0"
          aria-label="Correcto"
        />
      );
    }
    return (
      <HelpCircle
        size={size}
        className="text-muted shrink-0"
        aria-label="Pendiente"
      />
    );
  };

  const latencyValue =
    latency !== null && latency !== undefined
      ? `${Math.round(latency)} ms`
      : "—";
  const latencyTooltip =
    latency !== null && latency !== undefined
      ? `Latencia: ${latencyValue} (límite: ${maxLatency} ms)${
          uptimeDisplay ? ` · Uptime 24h: ${uptimeDisplay}` : ""
        }`
      : `Sin latencia registrada (límite: ${maxLatency} ms)`;

  return (
    <div
      data-testid="connectivity-card"
      role="button"
      tabIndex={0}
      aria-label={`Ver detalle de ${target.name}`}
      onClick={() => onSelect(target)}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          onSelect(target);
        }
      }}
      className={`group relative flex h-full flex-col justify-between rounded-2xl border cursor-pointer transition-all duration-150 ${
        isCompact ? "p-3.5 gap-3" : "p-4 gap-3.5"
      } ${cardSurfaceClass}`}
    >
      {/* Top Block: Status Icon / In-place Checkbox + Name + Hover Actions + Switch */}
      <div className="space-y-1 min-w-0">
        <div className="relative flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div
              className={`relative shrink-0 grid place-items-center ${
                isCompact ? "w-4 h-4" : "w-[18px] h-[18px]"
              }`}
            >
              <span
                className={`grid place-items-center transition-opacity duration-150 ${
                  forceCheckbox
                    ? "opacity-0 pointer-events-none"
                    : "opacity-100 group-hover:opacity-0 group-focus-within:opacity-0 [@media(hover:none)]:opacity-0"
                }`}
              >
                {renderStatusIcon(isCompact ? 16 : 18)}
              </span>

              <button
                type="button"
                role="checkbox"
                aria-checked={isSelected}
                aria-label={`Seleccionar ${target.name}`}
                title={isSelected ? "Deseleccionar" : "Seleccionar"}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(target);
                }}
                className={`sentinel-selection absolute inset-0 grid place-items-center rounded-[4px] border transition-all duration-150 cursor-pointer !min-h-0 !min-w-0 ${
                  isSelected
                    ? "border-accent bg-accent text-accent-fg opacity-100"
                    : forceCheckbox
                      ? "border-border-input bg-bg text-transparent hover:border-accent opacity-100"
                      : "border-border-input bg-bg text-transparent hover:border-accent opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto"
                }`}
              >
                <Check
                  size={11}
                  strokeWidth={3}
                  className={isSelected ? "opacity-100" : "opacity-0"}
                />
              </button>
            </div>

            <h3
              className={`font-semibold truncate leading-tight min-w-0 ${
                isCompact ? "text-[13px]" : "text-sm"
              } ${
                isFail
                  ? "text-down font-bold"
                  : isPaused
                    ? "text-muted"
                    : "text-fg group-hover:text-accent transition-colors"
              }`}
              title={`${target.name} · ${target.url}`}
            >
              {target.name}
            </h3>
          </div>

          {/* Right: Non-shifting Floating Hover Actions + Always-Visible Switch */}
          <div
            className="relative flex items-center shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-0.5 rounded-lg border border-border/80 bg-bg/95 backdrop-blur-sm px-0.5 py-0.5 shadow-lg absolute right-9 top-1/2 -translate-y-1/2 z-20 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto [@media(hover:none)]:static [@media(hover:none)]:translate-y-0 [@media(hover:none)]:mr-1.5 [@media(hover:none)]:border-0 [@media(hover:none)]:bg-transparent [@media(hover:none)]:p-0 [@media(hover:none)]:shadow-none [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto transition-opacity duration-150">
              <AdminButton
                capability="api_checks.scan"
                type="button"
                disabled={isScanning || !target.enabled}
                onClick={() => onScan(target)}
                title="Comprobar ahora"
                aria-label={`Comprobar ${target.name}`}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted hover:text-accent hover:bg-fg/10 transition-colors cursor-pointer disabled:opacity-40 !min-h-0 !min-w-0"
              >
                <RefreshCw
                  size={13}
                  className={isScanning ? "animate-spin text-accent" : ""}
                />
              </AdminButton>
              <AdminButton
                capability="api_checks.update"
                type="button"
                onClick={() => onEdit(target)}
                title="Editar endpoint"
                aria-label={`Editar ${target.name}`}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted hover:text-accent hover:bg-fg/10 transition-colors cursor-pointer !min-h-0 !min-w-0"
              >
                <Pencil size={13} />
              </AdminButton>
              <AdminButton
                capability="api_checks.delete"
                type="button"
                onClick={() => onDelete(target)}
                title="Eliminar endpoint"
                aria-label={`Eliminar ${target.name}`}
                className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted hover:text-down hover:bg-fg/10 transition-colors cursor-pointer !min-h-0 !min-w-0"
              >
                <Trash2 size={13} />
              </AdminButton>
            </div>

            <TargetEnabledSwitch
              enabled={target.enabled}
              capability="api_checks.update"
              onChange={() => onToggle(target)}
              size="compact"
            />
          </div>
        </div>

        {/* Line 2: Clean URL aligned directly under Name */}
        <p
          className={`${isCompact ? "pl-[24px] text-[11px]" : "pl-[26px] text-xs"} font-mono truncate text-muted`}
          title={target.url}
        >
          {cleanUrl}
        </p>

        {/* Line 3: Failure / Slow reason OR 24h Uptime + Contract summary */}
        <div
          className={`${isCompact ? "pl-[24px]" : "pl-[26px]"} min-h-[18px] flex items-center text-[11px] font-mono truncate`}
        >
          {failureReason ? (
            <span
              className={`inline-flex items-center gap-1.5 truncate ${
                isFail ? "text-down" : "text-warn"
              }`}
              title={`${failureReason}${failureProgress ? ` · ${failureProgress.label}` : ""}`}
            >
              <AlertTriangle size={11} className="shrink-0" />
              <span className="truncate">
                {failureReason}
                {failureProgress ? ` · ${failureProgress.label}` : ""}
              </span>
            </span>
          ) : isPass && uptimeDisplay ? (
            <span className="inline-flex items-center gap-1 truncate">
              <span className={`font-semibold ${uptimeColorClass}`}>
                {uptimeDisplay}
              </span>
              <span className="text-muted">· 24 h</span>
              {schemaSummary && (
                <span
                  className={`inline-flex items-center gap-0.5 truncate ${
                    schemaSummary.valid === true
                      ? "text-ok"
                      : schemaSummary.valid === false
                        ? "text-down"
                        : "text-muted"
                  }`}
                >
                  <span className="text-muted">·</span>
                  <span>{schemaSummary.label}</span>
                  {schemaSummary.valid === true && <Check size={10} aria-hidden="true" />}
                  {schemaSummary.valid === false && <X size={10} aria-hidden="true" />}
                </span>
              )}
            </span>
          ) : isPaused ? (
            <span className="text-muted truncate">
              {formatApiInterval(target.check_interval)} · en pausa
            </span>
          ) : state === "stale" ? (
            <span className="inline-flex items-center gap-1.5 text-warn truncate">
              <AlertTriangle size={11} className="shrink-0" />
              <span className="truncate">Sin actualizar</span>
            </span>
          ) : (
            <span className="text-muted truncate">
              {formatApiInterval(target.check_interval)}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Block: Fixed-height Big Metric + Method row & Full-width Slim History Bars */}
      <div className={isCompact ? "space-y-2" : "space-y-2.5"}>
        <div
          className={`flex items-center justify-between gap-2 ${
            isCompact ? "h-7" : "h-8"
          }`}
        >
          {/* Big Latency / Status Metric */}
          <div className="min-w-0 truncate flex items-center">
            {isPaused ? (
              <span
                className={`font-mono font-medium leading-none text-muted ${
                  isCompact ? "text-xs" : "text-sm"
                }`}
              >
                Pausado
              </span>
            ) : isFail ? (
              <div
                className="flex items-baseline gap-2 leading-none"
                title={latencyTooltip}
              >
                <span
                  className={`font-mono font-bold text-down ${
                    isCompact ? "text-base" : "text-xl"
                  }`}
                >
                  Con fallo
                </span>
                {latency !== null && latency !== undefined && (
                  <span className="text-[11px] font-mono text-muted tabular-nums">
                    {Math.round(latency)} ms
                  </span>
                )}
              </div>
            ) : (
              <span
                className={`font-mono font-bold leading-none tracking-tight tabular-nums ${getLatencyOwnColor(
                  latency,
                  maxLatency,
                )} ${isCompact ? "text-lg" : "text-2xl"}`}
                title={latencyTooltip}
              >
                {latencyValue}
              </span>
            )}
          </div>

          {/* Right: Clean Method Icon + Label (aligned with Protocol badge on Uptime cards) */}
          <span
            className={`inline-flex items-center gap-1 font-mono font-semibold leading-none uppercase shrink-0 ${
              isCompact ? "text-[11px]" : "text-xs"
            } ${isPaused ? "text-muted" : "text-accent"}`}
            title={`Método ${target.method} · ${formatApiInterval(target.check_interval)}`}
          >
            <Plug size={isCompact ? 12 : 13} className="shrink-0" />
            <span>{target.method}</span>
          </span>
        </div>

        {/* Full-width Slim History Bars (identical geometry to Uptime cards) */}
        <div
          className={`flex items-center gap-[3px] w-full ${
            isCompact ? "h-1.5" : "h-2"
          }`}
          aria-label={`Historial reciente de ${target.name}`}
        >
          {Array.from({ length: emptyCount }).map((_, idx) => (
            <div
              key={`empty-${idx}`}
              title={isPaused ? "Monitoreo pausado" : "Sin medición aún"}
              className={`flex-1 h-full rounded-[2px] ${
                isPaused
                  ? "bg-nodata/75"
                  : "bg-bg/50 border border-border/75"
              }`}
            />
          ))}
          {recent.map((bar) => (
            <div
              key={bar.id}
              title={formatBarTooltip(bar)}
              className={`flex-1 h-full rounded-[2px] transition-transform hover:scale-y-125 ${
                isPaused ? "bg-nodata/75" : getBarColor(bar.status)
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
