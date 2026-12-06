import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { api } from "../services/api";
import { useConnectivityRefresh } from "../hooks/useConnectivityRefresh";
import { emitScanFeedback, waitForFreshScan, type QueuedScan } from "../utils/scanPolling";
import RelativeTime from "../components/common/connectivity/RelativeTime";
import LatencyBand from "../components/shared/LatencyBand";
import EndpointHeader from "../components/monitoring/endpoint360/EndpointHeader";
import EndpointVerdictBanner from "../components/monitoring/endpoint360/EndpointVerdictBanner";
import EndpointKpiStrip from "../components/monitoring/endpoint360/EndpointKpiStrip";
import EndpointCoverageCard from "../components/monitoring/endpoint360/EndpointCoverageCard";
import EndpointAvailabilityTab from "../components/monitoring/endpoint360/EndpointAvailabilityTab";
import EndpointActivityTab from "../components/monitoring/endpoint360/EndpointActivityTab";
import EndpointConfigTab from "../components/monitoring/endpoint360/EndpointConfigTab";
import type {
  CoverageModuleKey,
  CoverageRow,
  EndpointOverviewPayload,
  EndpointRange,
  VerdictAction,
} from "../types/endpointOverview";

type MainTab = "overview" | "availability" | "activity" | "config";

const VALID_RANGES: EndpointRange[] = ["1h", "6h", "24h", "7d"];
const VALID_TABS: MainTab[] = ["overview", "availability", "activity", "config"];
const LEGACY_COVERAGE_TABS: CoverageModuleKey[] = ["ssl", "dns", "domain", "security"];

const TAB_ITEMS: Array<{ key: MainTab; label: string }> = [
  { key: "overview", label: "Resumen" },
  { key: "availability", label: "Disponibilidad" },
  { key: "activity", label: "Actividad" },
  { key: "config", label: "Configuración" },
];

export default function EndpointDetailPage() {
  const { targetId, id: routeId } = useParams<{ targetId?: string; id?: string }>();
  const id = targetId ?? routeId;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const refresh = useConnectivityRefresh();

  const rawReturnTo = searchParams.get("returnTo");
  const safeReturnTo =
    rawReturnTo && rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//")
      ? rawReturnTo
      : undefined;

  const rangeParam = searchParams.get("range") as EndpointRange | null;
  const range: EndpointRange =
    rangeParam && VALID_RANGES.includes(rangeParam) ? rangeParam : "24h";

  const rawTab = searchParams.get("tab") ?? "overview";
  const initialExpandedCoverage = LEGACY_COVERAGE_TABS.includes(rawTab as CoverageModuleKey)
    ? (rawTab as CoverageModuleKey)
    : null;
  const activeTab: MainTab = VALID_TABS.includes(rawTab as MainTab)
    ? (rawTab as MainTab)
    : "overview";

  const [data, setData] = useState<EndpointOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [expandedModule, setExpandedModule] = useState<CoverageModuleKey | null>(
    initialExpandedCoverage,
  );
  const [configFocus, setConfigFocus] = useState<"monitoring" | "notifications" | "coverage" | null>(
    null,
  );
  const [availabilityRefreshToken, setAvailabilityRefreshToken] = useState(0);

  useEffect(() => {
    if (initialExpandedCoverage) {
      setExpandedModule(initialExpandedCoverage);
    }
  }, [initialExpandedCoverage]);

  const loadOverview = useCallback(
    async (bypassCache = false, showSpinner = false) => {
      if (!id) {
        setError("Identificador de sitio inválido.");
        setLoading(false);
        return;
      }
      if (showSpinner) setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ range });
        if (bypassCache) qs.set("refresh", "1");
        const res = await api.get<{ data: EndpointOverviewPayload }>(
          `endpoints/${id}/overview/?${qs.toString()}`,
        );
        if (res.data?.data) {
          setData(res.data.data);
        } else {
          setError("No se pudo interpretar la respuesta del servidor.");
        }
      } catch {
        setError("No se pudo cargar la vista del sitio.");
      } finally {
        setLoading(false);
      }
    },
    [id, range],
  );

  useEffect(() => {
    loadOverview(false, true);
  }, [loadOverview]);

  useEffect(() => {
    if (!refresh.enabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadOverview(false, false);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refresh.enabled, loadOverview]);

  const updateParams = (updates: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([k, v]) => next.set(k, v));
    setSearchParams(next, { replace: true });
  };

  const handleRangeChange = (nextRange: EndpointRange) => {
    updateParams({ range: nextRange });
  };

  const handleTabChange = (nextTab: MainTab) => {
    setConfigFocus(null);
    updateParams({ tab: nextTab });
  };

  const handleScanNow = async () => {
    if (!id || !data || scanning) return;
    setScanning(true);
    const prevTs = data.last_check_at ? String(data.last_check_at) : null;
    try {
      const scanRes = await api.post<{ data?: QueuedScan } & QueuedScan>(
        `monitoring/${id}/scan/`,
      );
      const queued = scanRes.data?.data ?? scanRes.data;
      if (queued?.task_id) {
        await waitForFreshScan<EndpointOverviewPayload>(
          queued,
          async () => {
            const ov = await api.get<{ data: EndpointOverviewPayload }>(
              `endpoints/${id}/overview/?range=${range}&refresh=1`,
            );
            return ov.data.data;
          },
          (ov) => (ov.last_check_at ? String(ov.last_check_at) : prevTs),
          {
            label: data.endpoint.name,
            formatResult: (ov) => `${ov.endpoint.name} · comprobación actualizada`,
          },
        );
      }
      await loadOverview(true, false);
      setAvailabilityRefreshToken((v) => v + 1);
    } catch {
      emitScanFeedback({
        message: "No se pudo ejecutar la comprobación inmediata.",
        tone: "danger",
      });
    } finally {
      setScanning(false);
    }
  };

  const handleTogglePaused = async () => {
    if (!id || !data || togglingPause) return;
    setTogglingPause(true);
    try {
      await api.patch(`monitoring/${id}/`, { enabled: !data.endpoint.enabled });
      await loadOverview(true, false);
    } finally {
      setTogglingPause(false);
    }
  };

  const handleDelete = async () => {
    if (!id || !data || deleting) return;
    setDeleting(true);
    const dest = data.endpoint.target_type === "api" ? "/api-checks" : "/monitoring";
    try {
      await api.delete(`monitoring/${id}/`);
      navigate(dest);
    } finally {
      setDeleting(false);
      setDeleteModalOpen(false);
    }
  };

  const handleAcknowledge = async (
    payload: NonNullable<VerdictAction["payload"]>,
    causeId: string,
  ) => {
    setAcknowledgingId(causeId);
    try {
      await api.post("dashboard/acknowledge/", payload);
      await loadOverview(true, false);
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleUpdateCoverage = async (
    module: Exclude<CoverageModuleKey, "uptime">,
    nextIds: string[],
  ) => {
    if (!id) return;
    await api.patch(`monitoring/${id}/coverage/`, { [module]: nextIds });
    await loadOverview(true, false);
  };

  const handleLinkCandidate = async (module: CoverageModuleKey, candidateId: string) => {
    if (module === "uptime") return;
    await handleUpdateCoverage(module, candidateId ? [candidateId] : []);
  };

  const handleExpandCoverageModule = (module: CoverageModuleKey) => {
    setExpandedModule(module);
    if (activeTab !== "overview") {
      updateParams({ tab: "overview" });
    }
  };

  const linkedDependencies: CoverageRow[] = useMemo(() => {
    if (!data) return [];
    return data.coverage.filter((c) => c.module !== "uptime" && c.linked);
  }, [data]);

  if (loading && !data) {
    return (
      <div
        role="status"
        aria-label="Cargando vista del sitio..."
        className="compact-workspace space-y-5 font-sans pb-12 animate-pulse"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="h-6 w-60 rounded-md bg-surface-2" />
            <div className="h-3.5 w-80 max-w-full rounded-md bg-surface-2/70" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 rounded-full bg-surface-2" />
            <div className="h-8 w-28 rounded-full bg-surface-2" />
          </div>
        </div>
        <div className="h-14 w-full rounded-2xl bg-surface border border-border" />
        <div className="bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="px-4 py-3 space-y-2">
              <div className="h-3 w-20 rounded bg-surface-2/80" />
              <div className="h-5 w-16 rounded bg-surface-2" />
            </div>
          ))}
        </div>
        <div className="h-64 w-full rounded-2xl bg-surface border border-border p-5 space-y-3">
          <div className="h-4 w-32 rounded bg-surface-2" />
          <div className="h-44 w-full rounded-xl bg-surface-2/60" />
        </div>
        <span className="sr-only">Cargando vista del sitio...</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-down/30 bg-down/8 p-6 max-w-xl mx-auto my-8 space-y-3 text-xs">
        <p className="text-down font-medium">{error}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => loadOverview(false, true)}
            className="rounded-lg border border-border-base bg-bg-card px-3 py-1.5 text-text-main hover:bg-bg-card-hover cursor-pointer !min-h-0"
          >
            Reintentar
          </button>
          <Link to={safeReturnTo ?? "/monitoring"} className="text-text-muted hover:text-text-main underline">
            Volver al listado
          </Link>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const lastCheckIso = data.last_check_at ? new Date(data.last_check_at).toISOString() : null;
  const originFooterLabel =
    data.endpoint.origin === "agent"
      ? `guardián ${data.endpoint.agent_probe_name || "Senti9"}`
      : "cloud";

  return (
    <div className="space-y-4 min-w-0">
      <EndpointHeader
        data={data}
        backTo={safeReturnTo}
        range={range}
        onRangeChange={handleRangeChange}
        onScanNow={handleScanNow}
        scanning={scanning}
        onTogglePaused={handleTogglePaused}
        togglingPause={togglingPause}
        onEdit={() => {
          setConfigFocus("monitoring");
          updateParams({ tab: "config" });
        }}
        onOpenNotifications={() => {
          setConfigFocus("notifications");
          updateParams({ tab: "config" });
        }}
        onRequestDelete={() => setDeleteModalOpen(true)}
      />

      <EndpointVerdictBanner
        verdict={data.verdict}
        onAcknowledge={handleAcknowledge}
        onScanNow={handleScanNow}
        onExpandCoverage={handleExpandCoverageModule}
        acknowledgingId={acknowledgingId}
        scanning={scanning}
      />

      <nav aria-label="Secciones del sitio" className="endpoint-tabs">
        {TAB_ITEMS.map((tab) => {
          const isCurrent = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => handleTabChange(tab.key)}
              aria-current={isCurrent ? "page" : undefined}
              className={`text-xs transition-colors cursor-pointer !min-h-0 ${
                isCurrent ? "text-text-main" : "text-text-muted hover:text-text-main"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === "overview" && (
        <div className="space-y-4">
          <EndpointKpiStrip
            kpis={data.kpis}
            range={range}
            onSelectHeadersCard={() => setExpandedModule("security")}
            onSelectExpiryCard={() => {
              if (data.kpis.next_expiry) setExpandedModule(data.kpis.next_expiry.module);
            }}
          />

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
            <div className="xl:col-span-2 min-w-0">
              <LatencyBand
                buckets={data.series.buckets}
                gaps={data.series.gaps}
                events={data.series.events}
                range={range}
                bucketSeconds={data.series.bucket_seconds}
                latencyLimitMs={data.series.latency_limit_ms}
                coverageSummary={data.kpis.availability.coverage_summary}
                compact={data.kpis.availability.coverage_pct < 25}
              />
            </div>

            <div className="space-y-4">
              <EndpointCoverageCard
                coverage={data.coverage}
                expandedModule={expandedModule}
                onToggleModule={setExpandedModule}
                onLinkCandidate={handleLinkCandidate}
                onGoToConfig={() => {
                  setConfigFocus("coverage");
                  updateParams({ tab: "config" });
                }}
              />

              {/* Compact recent changes card balancing right column with the chart */}
              <section
                aria-label="Cambios recientes"
                className="rounded-xl border border-border-base bg-bg-card overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-border-base/80 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text-main">Cambios recientes</h2>
                  <button
                    type="button"
                    onClick={() => updateParams({ tab: "activity" })}
                    className="text-[11px] font-medium text-text-muted hover:text-text-main cursor-pointer !min-h-0"
                  >
                    Ver historial →
                  </button>
                </div>

                {data.activity.timeline.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-text-dim">
                    Sin cambios registrados en este rango.
                  </p>
                ) : (
                  <ul className="divide-y divide-border-base/60">
                    {data.activity.timeline.slice(0, 6).map((item) => {
                      const dotCls =
                        item.to === "down"
                          ? "bg-down"
                          : item.to === "degraded"
                            ? "bg-warn"
                            : item.to === "healthy"
                              ? "bg-ok"
                              : item.to === "info"
                                ? "bg-accent"
                                : "bg-nodata";
                      return (
                        <li key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-2.5 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${dotCls}`} />
                            <span className="text-text-main truncate">{item.title}</span>
                          </div>
                          <span className="text-[11px] text-text-dim shrink-0">
                            <RelativeTime
                              value={new Date(item.at).toISOString()}
                              className="font-sans tabular-nums"
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {activeTab === "availability" && (
        <EndpointAvailabilityTab
          targetId={data.endpoint.id}
          range={range}
          series={data.series}
          coverageSummary={data.kpis.availability.coverage_summary}
          kpis={data.kpis}
          daily30d={data.daily_30d}
          refreshToken={availabilityRefreshToken}
        />
      )}

      {activeTab === "activity" && (
        <EndpointActivityTab
          activity={data.activity}
          targetId={data.endpoint.id}
          targetName={data.endpoint.name}
          onDeploymentMutated={async () => {
            await loadOverview(true, false);
          }}
        />
      )}

      {activeTab === "config" && (
        <EndpointConfigTab
          endpoint={data.endpoint}
          coverage={data.coverage}
          destinations={data.destinations}
          focusSection={configFocus}
          onSaved={async () => {
            await loadOverview(true, false);
          }}
          onUpdateCoverage={handleUpdateCoverage}
          onTogglePaused={handleTogglePaused}
          togglingPause={togglingPause}
          onRequestDelete={() => setDeleteModalOpen(true)}
        />
      )}

      <footer className="pt-2 border-t border-border-base/60 flex items-center justify-between gap-3 flex-wrap text-[11px] text-text-dim font-sans tabular-nums">
        <span className="inline-flex items-center gap-2 flex-wrap">
          <span>
            Último chequeo{" "}
            {lastCheckIso ? (
              <RelativeTime value={lastCheckIso} className="font-sans tabular-nums text-text-muted" />
            ) : (
              "sin registros"
            )}{" "}
            · origen {originFooterLabel}
          </span>
          {data.state.is_stale && (
            <span className="rounded border border-warn/35 bg-warn/10 px-1.5 py-0.5 text-[10px] font-medium text-warn">
              Sin actualizar
            </span>
          )}
        </span>
        <span>Horas expresadas en UTC</span>
      </footer>

      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-endpoint-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgb(0_0_0/var(--overlay-alpha))] p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-border-base bg-bg-card p-5 space-y-4 shadow-2xl">
            <div className="space-y-1.5">
              <h2
                id="delete-endpoint-dialog-title"
                className="text-base font-semibold text-text-main"
              >
                Eliminar {data.endpoint.name}
              </h2>
              <p className="text-xs text-text-muted">
                Se eliminarán{" "}
                <span className="font-semibold text-text-main tabular-nums">
                  {data.endpoint.total_checks_count ?? data.kpis.availability.total_checks}
                </span>{" "}
                comprobaciones históricas y se cerrarán los incidentes abiertos de este sitio.
              </p>
            </div>

            {linkedDependencies.length > 0 && (
              <div className="rounded-lg border border-warn/30 bg-warn/8 p-3 space-y-1.5 text-xs">
                <p className="font-medium text-warn">
                  Se desvincularán {linkedDependencies.length} módulos asociados:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                  {linkedDependencies.map((dep) => (
                    <li key={dep.module}>
                      {dep.label}: {dep.key_value || "vinculado"}
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-text-dim">
                  Los recursos seguirán existiendo de forma independiente en sus respectivos módulos.
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteModalOpen(false)}
                className="rounded-lg border border-border-base bg-bg-dark/60 px-3 py-1.5 text-xs font-medium text-text-main hover:bg-bg-card-hover cursor-pointer !min-h-0"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-lg bg-down px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-down disabled:opacity-50 cursor-pointer !min-h-0"
              >
                {deleting && <Loader2 size={13} className="animate-spin" />}
                <span>Eliminar definitivamente</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
