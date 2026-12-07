import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useCapability } from "../../hooks/useCapability";
import { useConnectivityRefresh } from "../../hooks/useConnectivityRefresh";
import { api } from "../../services/api";
import type {
  APICheckMetrics,
  APICheckResult,
  APICheckTarget,
} from "../../types/api_checks";
import AdminButton from "../common/AdminButton";
import RelativeTime from "../common/connectivity/RelativeTime";
import ResourceDetailDrawer from "../common/connectivity/ResourceDetailDrawer";
import APICheckConfigSection from "./APICheckConfigSection";
import APICheckLatencyChart, {
  RANGE_OPTIONS,
  type RangeKey,
} from "./APICheckLatencyChart";
import {
  buildVerificationDisplayItems,
  formatCooldownMMSS,
} from "./APICheckVerificationHelpers";
import {
  API_STATE_META,
  buildSafeCurl,
  formatAlertFailureProgress,
  formatApiInterval,
  formatResultStatusEs,
  getAPICheckAgeMinutes,
  getAPICheckHealthState,
  getAPICheckRawState,
  getApiFailureReason,
  getLatencyOwnColor,
  getMethodBadgeClass,
  isAPICheckStale,
  stripProtocol,
} from "./useAPIChecks";

export interface APICheckDetailDrawerProps {
  target: APICheckTarget | null;
  targets: APICheckTarget[];
  onSelectTarget: (target: APICheckTarget) => void;
  onClose: () => void;
  onScan: (id: string) => Promise<unknown>;
  isScanning: boolean;
  onEdit: (target: APICheckTarget) => void;
  onDelete: (target: APICheckTarget) => void;
}

export default function APICheckDetailDrawer({
  target,
  targets,
  onSelectTarget,
  onClose,
  onScan,
  isScanning,
  onEdit,
  onDelete,
}: APICheckDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<"results" | "config">("results");
  const [range, setRange] = useState<RangeKey>("24h");
  const [resultFilter, setResultFilter] = useState<"all" | "failures">("all");
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [expandedStreakIds, setExpandedStreakIds] = useState<
    Record<string, boolean>
  >({});
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const autoRefresh = useConnectivityRefresh();
  const canScan = useCapability("api_checks.scan");
  const canDelete = useCapability("api_checks.delete");

  const retrySeconds =
    target?.scan_availability?.status === "cooldown"
      ? target.scan_availability.retry_after_seconds || 0
      : 0;

  useEffect(() => {
    setCooldownLeft(retrySeconds);
  }, [retrySeconds, target?.id]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  useEffect(() => {
    setExpandedRowId(null);
    setExpandedStreakIds({});
    setShowAllRuns(false);
    setResultFilter("all");
    setMenuOpen(false);
  }, [target?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const { data: metricsData } = useQuery({
    queryKey: ["api-check-metrics", target?.id, range],
    queryFn: async () => {
      if (!target) return undefined;
      const response = await api.get(
        `api-checks/${target.id}/metrics/?range=${range}`,
      );
      return response.data?.data as APICheckMetrics;
    },
    enabled: Boolean(target),
    refetchInterval: autoRefresh.refetchInterval,
    retry: false,
  });

  const { data: results, isLoading: isLoadingResults } = useQuery({
    queryKey: ["api-check-results", target?.id, range],
    queryFn: async () => {
      if (!target) return [];
      const response = await api.get(
        `api-checks/${target.id}/results/?range=${range}&limit=100`,
      );
      return (response.data?.data || []) as APICheckResult[];
    },
    enabled: Boolean(target),
    refetchInterval: autoRefresh.refetchInterval,
  });

  const safeResults = useMemo(() => results || [], [results]);
  const effectiveRetentionDays =
    metricsData?.retention_days ??
    autoRefresh.subscription?.limits?.metrics_retention_days;
  const effectiveAllowedRanges = metricsData?.allowed_ranges;

  useEffect(() => {
    if (effectiveAllowedRanges && !effectiveAllowedRanges.includes(range)) {
      setRange("24h");
    }
  }, [effectiveAllowedRanges, range]);

  const windowLabel =
    RANGE_OPTIONS.find((r) => r.key === range)?.label || "24 h";

  // Server-side non-truncated KPIs scoped strictly to the selected time range
  const windowMetrics = useMemo(() => {
    if (metricsData) {
      return {
        total: metricsData.total_checks,
        uptimePct: metricsData.uptime_pct,
        p95Ms: metricsData.p95_ms !== null ? Math.round(metricsData.p95_ms) : null,
        failures: metricsData.failed_checks,
      };
    }
    return {
      total: 0,
      uptimePct: null as number | null,
      p95Ms: null as number | null,
      failures: 0,
    };
  }, [metricsData]);

  const filteredResults = useMemo(() => {
    if (resultFilter === "failures") {
      return safeResults.filter((r) => r.status !== "pass");
    }
    return safeResults;
  }, [safeResults, resultFilter]);

  const expectedStatusForList = target?.expected_status ?? 200;
  const { items: displayItems, hiddenCount } = useMemo(
    () =>
      buildVerificationDisplayItems(
        filteredResults,
        expectedStatusForList,
        showAllRuns,
      ),
    [filteredResults, expectedStatusForList, showAllRuns],
  );

  if (!target) return null;

  const stale = isAPICheckStale(target);
  const rawState = getAPICheckRawState(target);
  const state = getAPICheckHealthState(target);
  const meta = API_STATE_META[state];
  const failureReason = getApiFailureReason(target);
  const ageMinutes = getAPICheckAgeMinutes(target.last_checked_at);
  const consecutive = target.consecutive_failures || 0;
  const failureProgress = formatAlertFailureProgress(target);

  const currentIdx = targets.findIndex((t) => t.id === target.id);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < targets.length - 1;
  const goPrev = () => {
    if (hasPrev) onSelectTarget(targets[currentIdx - 1]);
  };
  const goNext = () => {
    if (hasNext) onSelectTarget(targets[currentIdx + 1]);
  };

  const curlCommand = buildSafeCurl(target);
  const cleanUrl = stripProtocol(target.url);
  const schemaEntries = Object.entries(target.expected_schema || {});
  const showContractCol = schemaEntries.length > 0 && target.method !== "HEAD";
  const latestResult = safeResults[0];
  const latestFailureMap = new Map(
    (latestResult?.schema_failures || target.last_schema_failures || []).map(
      (f) => [f.field, f],
    ),
  );
  const destinations = target.alert_summary?.destinations || [];
  const alertAfter = target.alert_after_failures ?? 2;

  const scanBlockedByCooldown = cooldownLeft > 0;
  const scanBlockedByStatus =
    target.scan_availability?.status === "disabled" ||
    target.scan_availability?.status === "pending" ||
    target.scan_availability?.status === "read_only" ||
    target.scan_availability?.status === "subscription_required";
  const scanDisabled =
    isScanning || scanBlockedByCooldown || scanBlockedByStatus;

  const displayedTotal =
    windowMetrics.total > 0
      ? windowMetrics.total
      : range === "24h"
        ? (target.checks_24h ?? 0)
        : 0;
  const displayedUptime =
    windowMetrics.uptimePct !== null
      ? windowMetrics.uptimePct
      : range === "24h"
        ? (target.uptime_24h ?? null)
        : null;
  const displayedP95 =
    windowMetrics.p95Ms !== null
      ? windowMetrics.p95Ms
      : range === "24h" && target.p95_latency_24h != null
        ? Math.round(target.p95_latency_24h)
        : null;
  const displayedFailures =
    windowMetrics.total > 0
      ? windowMetrics.failures
      : range === "24h"
        ? (target.failures_24h ?? 0)
        : 0;

  const p95LimitPct =
    displayedP95 !== null && target.expected_response_time_ms > 0
      ? Math.round((displayedP95 / target.expected_response_time_ms) * 100)
      : null;

  const nonPassCount = safeResults.filter((r) => r.status !== "pass").length;

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopiedCurl(true);
    } catch {
      setCopiedCurl(false);
    }
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  const renderSingleResultRow = (res: APICheckResult) => {
    const isExpanded = expandedRowId === res.id;
    const isBad = res.status !== "pass";
    const hasHttpResponse =
      res.http_status !== null && res.http_status !== undefined;
    const statusDiffers =
      hasHttpResponse && res.http_status !== target.expected_status;
    const totalContractFields = schemaEntries.length;
    const failedContractFields = res.schema_failures?.length || 0;
    const colSpanTotal = showContractCol ? 5 : 4;

    return (
      <Fragment key={res.id}>
        <tr
          onClick={() => setExpandedRowId(isExpanded ? null : res.id)}
          title="Haz clic para inspeccionar detalles de esta verificación"
          className={`cursor-pointer transition-colors ${
            isExpanded ? "bg-surface/80" : "hover:bg-surface-2/70"
          }`}
        >
          <td className="py-2 px-2.5 text-muted text-[11px] whitespace-nowrap tabular-nums">
            {new Date(res.checked_at).toLocaleTimeString("es-ES", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </td>
          <td className="py-2 px-2 whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5">
              {res.status === "pass" ? (
                <CheckCircle2
                  size={13}
                  className="text-ok shrink-0"
                  aria-label="Correcto"
                />
              ) : res.status === "slow" || res.status === "rate_limited" ? (
                <AlertTriangle
                  size={13}
                  className="text-warn shrink-0"
                  aria-label={formatResultStatusEs(res.status)}
                />
              ) : (
                <XCircle
                  size={13}
                  className="text-down shrink-0"
                  aria-label={formatResultStatusEs(res.status)}
                />
              )}
              {statusDiffers && (
                <span className="text-[11px] font-mono font-semibold text-down tabular-nums">
                  {res.http_status}
                </span>
              )}
              {!statusDiffers && res.status === "slow" && (
                <span className="text-[11px] font-sans text-warn">
                  Lento
                </span>
              )}
              {!statusDiffers && res.status === "rate_limited" && (
                <span className="text-[11px] font-mono text-warn">
                  429
                </span>
              )}
            </span>
          </td>
          {!hasHttpResponse ? (
            <td
              colSpan={showContractCol ? 2 : 1}
              className="py-2 px-2 text-[11px] font-mono text-down/90 truncate max-w-[220px]"
              title={res.error_message || "Sin respuesta"}
            >
              {res.error_message || "Sin respuesta"}
            </td>
          ) : (
            <>
              <td
                className={`py-2 px-2 text-[11px] tabular-nums whitespace-nowrap ${getLatencyOwnColor(
                  res.response_time_ms,
                  target.expected_response_time_ms,
                )}`}
              >
                {res.response_time_ms !== null
                  ? `${Math.round(res.response_time_ms)} ms`
                  : "—"}
              </td>
              {showContractCol && (
                <td className="py-2 px-2 text-center whitespace-nowrap">
                  {res.schema_valid === true ? (
                    <span
                      className="inline-flex items-center justify-center text-ok"
                      title="Contrato cumplido"
                    >
                      <Check size={13} aria-label="Contrato correcto" />
                    </span>
                  ) : res.schema_valid === false ? (
                    <span
                      className="inline-flex items-center justify-center gap-0.5 text-[11px] text-down font-semibold"
                      title="Contrato incumplido"
                    >
                      {totalContractFields > 0 && failedContractFields > 0 && (
                        <span>
                          {Math.min(failedContractFields, totalContractFields)}{" "}
                          de {totalContractFields}
                        </span>
                      )}
                      <X size={12} aria-label="Contrato fallido" />
                    </span>
                  ) : (
                    <span className="text-muted text-[11px]">—</span>
                  )}
                </td>
              )}
            </>
          )}
          <td className="py-2 px-2 text-muted text-right">
            {isExpanded ? (
              <ChevronDown size={13} className="inline" />
            ) : (
              <ChevronRight
                size={13}
                className={`inline ${isBad ? "text-muted" : "opacity-50"}`}
              />
            )}
          </td>
        </tr>

        {isExpanded && (
          <tr className="bg-surface/60">
            <td colSpan={colSpanTotal} className="p-3 space-y-2.5 font-sans">
              {res.error_message && (
                <div className="text-xs text-down font-mono">
                  Error: {res.error_message}
                </div>
              )}

              {statusDiffers && (
                <div className="text-xs text-down font-mono space-y-1">
                  <div>
                    HTTP {res.http_status} ≠ esperado {target.expected_status}
                  </div>
                  {res.http_status &&
                    [301, 302, 303, 307, 308].includes(res.http_status) &&
                    (() => {
                      const locEntry = Object.entries(res.response_headers || {}).find(
                        ([k]) => k.toLowerCase() === "location",
                      );
                      if (!locEntry?.[1]) return null;
                      return (
                        <div className="text-warn break-all">
                          Redirige a: {locEntry[1]} (Sentinel no sigue redirecciones)
                        </div>
                      );
                    })()}
                </div>
              )}

              {!!res.schema_failures?.length && (
                <div className="rounded-lg border border-down/30 bg-down/10 p-2.5 space-y-1 text-[11px]">
                  <div className="font-semibold text-down">
                    Contrato incumplido:
                  </div>
                  {res.schema_failures.map((f) => (
                    <div key={f.field} className="font-mono text-fg">
                      <span className="text-down">&quot;{f.field}&quot;</span>{" "}
                      esperado{" "}
                      <span className="text-ok">{f.expected}</span>,
                      recibido{" "}
                      <span className="text-warn">{f.received}</span>
                    </div>
                  ))}
                </div>
              )}

              {res.response_preview && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-muted">
                    Respuesta (enmascarada, máx. 2 KB)
                  </div>
                  <pre className="max-h-44 overflow-auto rounded-lg border border-border/70 bg-bg p-2.5 text-[11px] font-mono text-muted whitespace-pre-wrap break-all">
                    {res.response_preview}
                  </pre>
                </div>
              )}

              {res.response_headers &&
                Object.keys(res.response_headers).length > 0 && (
                  <details className="text-[11px]">
                    <summary className="cursor-pointer text-muted hover:text-fg select-none">
                      Cabeceras de respuesta (
                      {Object.keys(res.response_headers).length})
                    </summary>
                    <div className="mt-1.5 max-h-32 overflow-auto rounded-lg border border-border/60 bg-bg p-2 font-mono text-[10px] space-y-0.5 text-muted">
                      {Object.entries(res.response_headers).map(([k, v]) => (
                        <div key={k} className="truncate">
                          <span className="text-muted">{k}:</span> {v}
                        </div>
                      ))}
                    </div>
                  </details>
                )}

              {!res.error_message &&
                !res.schema_failures?.length &&
                !res.response_preview &&
                res.status === "pass" && (
                  <div className="text-[11px] text-ok">
                    Verificación correcta: HTTP {res.http_status ?? target.expected_status},
                    latencia dentro del límite
                    {showContractCol ? " y contrato cumplido." : "."}
                  </div>
                )}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <ResourceDetailDrawer
      focusKey={target.id}
      ariaLabel={`Detalle del endpoint ${target.name}`}
      title={target.name}
      status={{
        label: meta.label,
        tone: meta.tone,
        shape: meta.shape,
        iconClassName: meta.textClass,
      }}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={goPrev}
      onNext={goNext}
      prevLabel="Endpoint anterior"
      nextLabel="Siguiente endpoint"
      onEscapeIntercept={() => {
        if (!menuOpen) return false;
        setMenuOpen(false);
        return true;
      }}
      onClose={onClose}
      headerExtra={
        <>
          {/* Row 2: Neutral METHOD + stripped host/path ↗ · cada X min */}
          <div className="flex items-center gap-1.5 text-xs font-mono text-muted min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 leading-none ${getMethodBadgeClass()}`}
            >
              {target.method}
            </span>
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-fg hover:text-accent transition-colors truncate min-w-0"
              title={target.url}
            >
              <span className="truncate">{cleanUrl}</span>
              <ExternalLink size={11} className="text-muted shrink-0" />
            </a>
            <span aria-hidden="true" className="text-muted shrink-0">
              ·
            </span>
            <span className="text-muted shrink-0">
              {formatApiInterval(target.check_interval)}
            </span>
          </div>

          {/* Row 3: [Comprobar ahora · 2:12] [Editar] ... [⋯] */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              {canScan && (
                <button
                  type="button"
                  disabled={scanDisabled}
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.blur();
                    void onScan(target.id);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-accent text-accent-fg font-semibold text-xs hover:bg-accent/90 disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 !min-h-0"
                  title={
                    scanBlockedByCooldown
                      ? `Disponible en ${formatCooldownMMSS(cooldownLeft)}`
                      : "Ejecutar comprobación ahora"
                  }
                >
                  <RefreshCw
                    size={13}
                    className={isScanning ? "animate-spin" : ""}
                  />
                  <span>
                    {isScanning
                      ? "Comprobando..."
                      : scanBlockedByCooldown
                        ? `Comprobar ahora · ${formatCooldownMMSS(cooldownLeft)}`
                        : "Comprobar ahora"}
                  </span>
                </button>
              )}

              <AdminButton
                capability="api_checks.update"
                type="button"
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  onEdit(target);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-surface text-fg hover:border-accent/50 hover:text-accent text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 !min-h-0"
              >
                <Pencil size={12} />
                <span>Editar</span>
              </AdminButton>
            </div>

            {/* Overflow Menu (Copiar cURL, Eliminar) */}
            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  if (e.detail > 0) e.currentTarget.blur();
                  setMenuOpen((prev) => !prev);
                }}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Más acciones del endpoint"
                className="h-8 w-8 grid place-items-center rounded-full border border-border bg-surface text-muted hover:text-fg hover:bg-surface-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 !min-h-0 !min-w-0"
              >
                <MoreHorizontal size={15} />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-9 z-50 w-48 rounded-xl border border-border-accent/70 bg-bg p-1 shadow-2xl text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleCopyCurl();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-fg hover:bg-surface-2 cursor-pointer !min-h-0"
                  >
                    <Copy size={13} className="text-accent shrink-0" />
                    <span>Copiar cURL</span>
                  </button>
                  {canDelete && (
                    <>
                      <div className="my-1 border-t border-border/70" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onDelete(target);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-down hover:bg-down/15 cursor-pointer !min-h-0"
                      >
                        <Trash2 size={13} className="shrink-0" />
                        <span>Eliminar endpoint</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Always-visible Alert Destinations / Notification Banner above tabs */}
          {destinations.length === 0 ? (
            <div className="rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-warn min-w-0">
                <Bell size={13} className="shrink-0 text-warn" />
                <span className="truncate">
                  Nadie será notificado si este endpoint falla
                </span>
              </div>
              <Link
                to="/notifications"
                className="inline-flex items-center gap-1 text-warn hover:text-warn font-semibold whitespace-nowrap shrink-0"
              >
                <span>Agregar destino</span>
                <ArrowUpRight size={12} />
              </Link>
            </div>
          ) : (
            <div className="rounded-xl border border-border/70 bg-surface/80 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-muted min-w-0">
                <Bell size={13} className="shrink-0 text-accent" />
                <span className="truncate">
                  Se avisará tras{" "}
                  <strong className="text-fg">
                    {alertAfter} {alertAfter === 1 ? "fallo" : "fallos"}
                  </strong>{" "}
                  a {destinations.map((d) => d.name).join(", ")}
                </span>
              </div>
              <Link
                to="/notifications"
                className="text-[11px] text-muted hover:text-accent shrink-0"
              >
                Canales →
              </Link>
            </div>
          )}

          {/* Two clean tabs: Resultados | Configuración */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 rounded-xl bg-surface border border-border/70 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "results"}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                setActiveTab("results");
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 !min-h-0 ${
                activeTab === "results"
                  ? "bg-accent/15 text-accent font-semibold"
                  : "text-muted hover:text-fg"
              }`}
            >
              Resultados
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "config"}
              onClick={(e) => {
                if (e.detail > 0) e.currentTarget.blur();
                setActiveTab("config");
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 !min-h-0 ${
                activeTab === "config"
                  ? "bg-accent/15 text-accent font-semibold"
                  : "text-muted hover:text-fg"
              }`}
            >
              Configuración
            </button>
          </div>
        </>
      }
      footer={
        <span className={stale ? "text-warn font-semibold" : ""}>
          Último chequeo{" "}
          <RelativeTime
            value={target.last_checked_at}
            emptyLabel="sin ejecutar"
            className={stale ? "text-warn font-semibold" : "text-muted"}
          />{" "}
          · origen {target.scan_availability?.measurement?.origin || "cloud"}
        </span>
      }
    >
      {/* Unified State Strip: Failure / Stale / Healthy Operational */}
      {stale || failureReason ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
            rawState === "fail" && !stale
              ? "border-down/35 bg-down/10 text-down"
              : "border-warn/35 bg-warn/10 text-warn"
          }`}
        >
          {stale && rawState !== "fail" ? (
            <Clock size={14} className="shrink-0 mt-0.5 text-warn" />
          ) : (
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 font-mono text-[11px] leading-relaxed">
            {stale ? (
              rawState === "fail" && consecutive > 0 ? (
                <>
                  Falló en las últimas{" "}
                  <span className="font-semibold">
                    {consecutive}{" "}
                    {consecutive === 1
                      ? "comprobación"
                      : "comprobaciones"}
                  </span>
                  {failureReason ? ` · ${failureReason}` : ""}
                  {ageMinutes !== null
                    ? ` · sin datos desde hace ${ageMinutes} min`
                    : ""}
                </>
              ) : (
                <>
                  Sin datos desde hace{" "}
                  <span className="font-semibold">
                    {ageMinutes ?? 0} min
                  </span>{" "}
                  (cadencia {formatApiInterval(target.check_interval)}) · último
                  resultado: {API_STATE_META[rawState].label}
                  {failureReason ? ` (${failureReason})` : ""}
                </>
              )
            ) : (
              <>
                {target.failing_since ? (
                  <>
                    Fallando desde{" "}
                    <RelativeTime
                      value={target.failing_since}
                      className="font-semibold"
                    />
                    {" · "}
                  </>
                ) : null}
                <span className="font-semibold">{failureReason}</span>
                {failureProgress ? ` · ${failureProgress.label}` : ""}
              </>
            )}
          </div>
        </div>
      ) : state === "pass" ? (
        <div className="rounded-xl border border-ok/25 bg-ok/[0.06] px-3.5 py-2 text-xs text-ok/90 flex items-center gap-2">
          <CheckCircle2 size={14} className="shrink-0 text-ok" />
          <span className="truncate">
            <strong className="font-semibold text-ok">Operativo</strong>
            {displayedTotal > 0
              ? displayedFailures === 0
                ? ` · ${displayedTotal} ${displayedTotal === 1 ? "ejecución" : "ejecuciones"} sin fallos`
                : ` · ${displayedTotal - displayedFailures} de ${displayedTotal} correctas`
              : ""}
            {target.last_checked_at ? (
              <>
                {" · última "}
                <RelativeTime
                  value={target.last_checked_at}
                  className="text-ok/80"
                />
              </>
            ) : null}
          </span>
        </div>
      ) : null}

      {/* TAB 1: RESULTADOS */}
      {activeTab === "results" && (
        <div className="space-y-4 font-sans">
          {/* 3 Real KPIs aligned with the selected window */}
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl border border-border/70 bg-bg/70 px-3 py-2.5">
              <div className="text-[11px] text-muted">Disp. {windowLabel}</div>
              <div className="text-base font-bold font-mono text-fg mt-0.5 tabular-nums">
                {displayedUptime !== null ? `${displayedUptime}%` : "—"}
              </div>
              {displayedTotal > 0 && (
                <div className="text-[10px] text-muted mt-0.5 truncate">
                  sobre {displayedTotal}{" "}
                  {displayedTotal === 1 ? "ejecución" : "ejecuciones"}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border/70 bg-bg/70 px-3 py-2.5">
              <div className="text-[11px] text-muted">Latencia p95</div>
              <div
                className={`text-base font-bold font-mono mt-0.5 tabular-nums ${getLatencyOwnColor(
                  displayedP95,
                  target.expected_response_time_ms,
                )}`}
              >
                {displayedP95 !== null ? `${displayedP95} ms` : "—"}
              </div>
              {p95LimitPct !== null && (
                <div className="text-[10px] text-muted mt-0.5 truncate font-mono">
                  {p95LimitPct}% del límite
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border/70 bg-bg/70 px-3 py-2.5">
              <div className="text-[11px] text-muted">
                Fallos {windowLabel}
              </div>
              <div
                className={`text-base font-bold font-mono mt-0.5 tabular-nums ${
                  displayedFailures > 0 ? "text-down" : "text-fg"
                }`}
              >
                {displayedTotal > 0 ? displayedFailures : "—"}
              </div>
              <div className="text-[10px] text-muted mt-0.5 truncate">
                {displayedTotal > 0
                  ? displayedFailures === 0
                    ? "sin incidencias"
                    : `de ${displayedTotal} checks`
                  : "sin muestras"}
              </div>
            </div>
          </div>

          {/* Interactive Latency Chart with Range Selector & Limit Line */}
          <APICheckLatencyChart
            metrics={metricsData}
            limitMs={target.expected_response_time_ms}
            range={range}
            onRangeChange={setRange}
            allowedRanges={effectiveAllowedRanges}
            retentionDays={effectiveRetentionDays}
          />

          {/* Smart Condensed Verifications Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-fg">
                Verificaciones
              </h3>

              {/* Two-option filter: Todas · Solo fallos */}
              <div className="inline-flex items-center rounded-lg border border-border/70 bg-bg p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setResultFilter("all")}
                  className={`px-2.5 py-0.5 rounded-md transition-colors cursor-pointer !min-h-0 ${
                    resultFilter === "all"
                      ? "bg-surface text-fg font-semibold"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => setResultFilter("failures")}
                  className={`px-2.5 py-0.5 rounded-md transition-colors cursor-pointer !min-h-0 inline-flex items-center gap-1 ${
                    resultFilter === "failures"
                      ? "bg-surface text-fg font-semibold"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  <span>Solo fallos</span>
                  {nonPassCount > 0 && (
                    <span className="font-mono text-[10px] text-down">
                      ({nonPassCount})
                    </span>
                  )}
                </button>
              </div>
            </div>

            {isLoadingResults ? (
              <div
                role="status"
                aria-label="Cargando historial de resultados..."
                className="rounded-xl border border-border bg-surface p-3 space-y-2 animate-pulse"
              >
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 py-1.5">
                    <div className="h-3 w-24 rounded bg-surface-2" />
                    <div className="h-4 w-16 rounded-full bg-surface-2" />
                    <div className="h-3 w-14 rounded bg-surface-2" />
                  </div>
                ))}
                <span className="sr-only">Cargando historial de resultados...</span>
              </div>
            ) : resultFilter === "failures" && filteredResults.length === 0 ? (
              <div className="rounded-xl border border-ok/25 bg-ok/[0.05] px-4 py-4 flex items-center justify-center gap-2 text-xs text-ok">
                <CheckCircle2 size={14} className="text-ok shrink-0" />
                <span>Sin fallos en las últimas {windowLabel}</span>
              </div>
            ) : displayItems.length > 0 ? (
              <div className="bg-bg/80 border border-border rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted text-[11px] bg-surface/80">
                      <th className="py-2 px-2.5">Hora</th>
                      <th className="py-2 px-2">Estado</th>
                      <th className="py-2 px-2">Latencia</th>
                      {showContractCol && (
                        <th className="py-2 px-2 text-center">Contrato</th>
                      )}
                      <th className="py-2 px-2 w-7" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-base/40 font-mono">
                    {displayItems.map((item) => {
                      const colSpanTotal = showContractCol ? 5 : 4;
                      if (item.kind === "day") {
                        return (
                          <tr
                            key={item.id}
                            className="bg-surface/50 border-y border-border/50"
                          >
                            <td
                              colSpan={colSpanTotal}
                              className="py-1 px-2.5 text-[10px] font-sans font-semibold text-muted"
                            >
                              {item.label}
                            </td>
                          </tr>
                        );
                      }

                      if (item.kind === "pass_streak") {
                        const open = Boolean(expandedStreakIds[item.id]);
                        return (
                          <Fragment key={item.id}>
                            <tr
                              onClick={() =>
                                setExpandedStreakIds((prev) => ({
                                  ...prev,
                                  [item.id]: !open,
                                }))
                              }
                              title="Haz clic para ver las ejecuciones individuales de esta racha"
                              className="cursor-pointer bg-ok/[0.04] hover:bg-ok/[0.08] transition-colors"
                            >
                              <td
                                colSpan={colSpanTotal - 1}
                                className="py-2 px-2.5 text-[11px] font-sans text-muted"
                              >
                                <span className="inline-flex items-center gap-1.5 flex-wrap">
                                  <CheckCircle2
                                    size={13}
                                    className="text-ok shrink-0"
                                  />
                                  <span className="font-semibold text-ok">
                                    {item.results.length} correctas
                                  </span>
                                  <span className="text-muted">·</span>
                                  <span className="font-mono text-muted">
                                    {item.fromTime} – {item.toTime}
                                  </span>
                                  {item.p95Ms !== null && (
                                    <>
                                      <span className="text-muted">·</span>
                                      <span className="font-mono text-muted">
                                        p95 {item.p95Ms} ms
                                      </span>
                                    </>
                                  )}
                                </span>
                              </td>
                              <td className="py-2 px-2 text-muted text-right">
                                {open ? (
                                  <ChevronDown size={13} className="inline" />
                                ) : (
                                  <ChevronRight size={13} className="inline" />
                                )}
                              </td>
                            </tr>
                            {open && item.results.map(renderSingleResultRow)}
                          </Fragment>
                        );
                      }

                      return renderSingleResultRow(item.result);
                    })}
                  </tbody>
                </table>

                {(hiddenCount > 0 || showAllRuns) && (
                  <div className="border-t border-border/60 bg-surface/50 px-3 py-2 flex items-center justify-between text-[11px]">
                    <span className="text-muted font-mono">
                      {showAllRuns
                        ? `Mostrando todas (${filteredResults.length})`
                        : `${filteredResults.length} ejecuciones en ${windowLabel}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllRuns((prev) => !prev)}
                      className="text-accent hover:underline font-semibold cursor-pointer !min-h-0"
                    >
                      {showAllRuns
                        ? "Mostrar resumen"
                        : `Ver todas (${filteredResults.length}) →`}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-bg/50 border border-border rounded-xl p-6 text-center">
                <p className="text-muted text-xs">
                  Sin ejecuciones registradas en las últimas {windowLabel}.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CONFIGURACIÓN (Contrato por campo + Reglas + cURL) */}
      {activeTab === "config" && (
        <APICheckConfigSection
          target={target}
          schemaEntries={schemaEntries}
          latestFailureMap={latestFailureMap}
          alertAfter={alertAfter}
          curlCommand={curlCommand}
          copiedCurl={copiedCurl}
          onCopyCurl={() => void handleCopyCurl()}
        />
      )}
    </ResourceDetailDrawer>
  );
}
