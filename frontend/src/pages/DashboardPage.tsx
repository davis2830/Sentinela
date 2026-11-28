import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BellOff,
  CheckCircle2,
  ExternalLink,
  Info,
  Rocket,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { apiFailure } from "../services/errors";
import type { MonitoringTarget } from "../types/monitoring";
import type { SSLCertificate } from "../types/ssl";
import type { DomainInfo } from "../types/domain";
import type { APICheckTarget } from "../types/api_checks";
import type { SecurityHeaderTarget } from "../types/security_headers";
import type { DNSRecord } from "../types/dns";
import type { Alert } from "../types/alerts";
import type { Incident } from "../types/incidents";
import type { AgentProbe } from "../types/agent_probe";
import QuickStartWizardModal from "../components/onboarding/QuickStartWizardModal";
import TrialStatusBanner from "../components/common/TrialStatusBanner";
import TwoFactorReminderBanner from "../components/common/TwoFactorReminderBanner";
import ScanAction from "../components/common/ScanAction";
import { NOCDrawer } from "../components/common/noc";
import { useConnectivityRefresh } from "../hooks/useConnectivityRefresh";
import { waitForFreshScan, type QueuedScan } from "../utils/scanPolling";
import { useAuthStore } from "../store/authStore";
import {
  buildDashboardActivityEvents,
  buildDashboardItems,
  isAttentionItem,
  type AuditLogItem,
  type DashboardAttentionItem,
  type DashboardFilterState,
  type DashboardModuleFilter,
  type DashboardRawItem,
  type DashboardSourceData,
} from "../utils/dashboardModel";
import NOCDashboardHeader from "../components/dashboard/NOCDashboardHeader";
import NOCExecutiveKpis, {
  type PerformanceScope,
} from "../components/dashboard/NOCExecutiveKpis";
import NOCPerformanceSection from "../components/dashboard/NOCPerformanceSection";
import NOCServicesBar, {
  type ServiceCategoryMetric,
  type ServiceModuleKey,
} from "../components/dashboard/NOCServicesBar";
import NOCRecentActivityFeed from "../components/dashboard/NOCRecentActivityFeed";
import NOCOperationalInbox from "../components/dashboard/NOCOperationalInbox";

type TimeRange = "1h" | "6h" | "24h" | "7d";

interface GlobalPerformance {
  period: string;
  scope?: PerformanceScope;
  summary: {
    operational_percentage?: number | null;
    operational_checks?: number;
    degraded_checks?: number;
    failed_checks?: number;
    avg_uptime: number | null;
    avg_latency: number | null;
    p95_latency?: number | null;
    p95_by_module?: { uptime: number | null; api: number | null };
    availability_by_module?: { uptime: number | null; api: number | null };
    total_checks: number;
    checks_per_minute: number;
  };
  points: Array<{
    timestamp: number;
    time: string;
    uptime: number | null;
    latency: number | null;
    p95_latency?: number | null;
    checks: number;
    operational_checks?: number;
    degraded_checks?: number;
    failed_checks?: number;
    checks_per_minute: number;
  }>;
}

interface NotificationChannelStub {
  id: string;
  enabled?: boolean;
}

const rangeMilliseconds: Record<TimeRange, number> = {
  "1h": 3_600_000,
  "6h": 21_600_000,
  "24h": 86_400_000,
  "7d": 604_800_000,
};

function listFromResponse<T>(response: { data?: { data?: T[] } }) {
  return response.data?.data ?? [];
}

function scanConfig(item: DashboardAttentionItem) {
  const config: Partial<
    Record<
      DashboardAttentionItem["type"],
      {
        endpoint: string;
        timestamp: (resource: DashboardRawItem) => string | null | undefined;
      }
    >
  > = {
    monitoring: {
      endpoint: "monitoring",
      timestamp: (resource) => (resource as MonitoringTarget).last_checked_at,
    },
    api_check: {
      endpoint: "api-checks",
      timestamp: (resource) => (resource as APICheckTarget).last_checked_at,
    },
    ssl: {
      endpoint: "ssl-certificates",
      timestamp: (resource) => (resource as SSLCertificate).last_scanned_at,
    },
    domain: {
      endpoint: "domains",
      timestamp: (resource) => (resource as DomainInfo).last_scanned_at,
    },
    dns: {
      endpoint: "dns-records",
      timestamp: (resource) => (resource as DNSRecord).last_scanned_at,
    },
    security: {
      endpoint: "security-headers",
      timestamp: (resource) =>
        (resource as SecurityHeaderTarget).last_checked_at,
    },
  };
  return config[item.type];
}

const scanResourceRoutes: Partial<
  Record<DashboardAttentionItem["type"], string>
> = {
  monitoring: "monitoring",
  api_check: "api-checks",
  ssl: "ssl-certificates",
  domain: "domains",
  dns: "dns-records",
  security: "security-headers",
};

function relativeAgeShort(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (mins < 60) return `hace ${Math.max(1, mins)} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canManage = Boolean(user?.is_staff);
  const autoRefresh = useConnectivityRefresh();
  const [timeRange, setTimeRange] = useState<TimeRange>("6h");
  const [perfScope, setPerfScope] = useState<PerformanceScope>("all");
  const [filters, setFilters] = useState<DashboardFilterState>({
    view: "attention",
    health: null,
    module: null,
  });
  const [selectedItem, setSelectedItem] =
    useState<DashboardAttentionItem | null>(null);
  const [showQuickStartWizard, setShowQuickStartWizard] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);

  const notify = useCallback(
    (message: string, type: "success" | "error" | "info") => {
      setNotification({ message, type });
      window.setTimeout(() => setNotification(null), 4500);
    },
    [],
  );

  const orgId = user?.organization?.id;
  const queryOptions = { refetchInterval: autoRefresh.refetchInterval };

  const monitoringQuery = useQuery<MonitoringTarget[]>({
    queryKey: ["dash-monitoring", orgId],
    queryFn: async () =>
      listFromResponse<MonitoringTarget>(await api.get("monitoring/")),
    ...queryOptions,
  });

  const subscriptionQuery = autoRefresh.subscriptionQuery;
  const onboardingKey = `sentinel_onboarding:${user?.id}`;
  const canSetup =
    canManage &&
    subscriptionQuery.isSuccess &&
    subscriptionQuery.data?.monitoring_allowed === true;

  useEffect(() => {
    if (
      !user?.id ||
      !canSetup ||
      !monitoringQuery.isSuccess ||
      monitoringQuery.data.length !== 0
    ) {
      return;
    }
    if (!localStorage.getItem(onboardingKey)) setShowQuickStartWizard(true);
  }, [
    user?.id,
    canSetup,
    monitoringQuery.isSuccess,
    monitoringQuery.data,
    onboardingKey,
  ]);

  const closeOnboarding = () => {
    if (localStorage.getItem(onboardingKey) !== "completed") {
      localStorage.setItem(onboardingKey, "dismissed");
    }
    localStorage.removeItem("sentinel_launch_onboarding");
    localStorage.removeItem("sentinela_launch_onboarding");
    setShowQuickStartWizard(false);
  };

  const apiQuery = useQuery<APICheckTarget[]>({
    queryKey: ["dash-api-checks", orgId],
    queryFn: async () =>
      listFromResponse<APICheckTarget>(await api.get("api-checks/")),
    ...queryOptions,
  });
  const sslQuery = useQuery<SSLCertificate[]>({
    queryKey: ["dash-ssl", orgId],
    queryFn: async () =>
      listFromResponse<SSLCertificate>(await api.get("ssl-certificates/")),
    ...queryOptions,
  });
  const domainQuery = useQuery<DomainInfo[]>({
    queryKey: ["dash-domains", orgId],
    queryFn: async () =>
      listFromResponse<DomainInfo>(await api.get("domains/")),
    ...queryOptions,
  });
  const dnsQuery = useQuery<DNSRecord[]>({
    queryKey: ["dash-dns-records", orgId],
    queryFn: async () =>
      listFromResponse<DNSRecord>(await api.get("dns-records/")),
    ...queryOptions,
  });
  const securityQuery = useQuery<SecurityHeaderTarget[]>({
    queryKey: ["dash-sec-headers", orgId],
    queryFn: async () =>
      listFromResponse<SecurityHeaderTarget>(
        await api.get("security-headers/"),
      ),
    ...queryOptions,
  });
  const alertsQuery = useQuery<Alert[]>({
    queryKey: ["dash-active-alerts", orgId],
    queryFn: async () =>
      listFromResponse<Alert>(await api.get("alerts/?status=active")),
    ...queryOptions,
  });
  const incidentsQuery = useQuery<Incident[]>({
    queryKey: ["dash-open-incidents", orgId],
    queryFn: async () =>
      listFromResponse<Incident>(await api.get("incidents/")).filter(
        (item) => item.status !== "resolved" && item.status !== "closed",
      ),
    ...queryOptions,
  });
  const agentsQuery = useQuery<AgentProbe[]>({
    queryKey: ["dash-agents", orgId],
    queryFn: async () =>
      listFromResponse<AgentProbe>(await api.get("agent-probes/")),
    ...queryOptions,
  });
  const auditQuery = useQuery<AuditLogItem[]>({
    queryKey: ["dash-audit", orgId],
    queryFn: async () =>
      listFromResponse<AuditLogItem>(await api.get("audit-logs/?limit=25")),
    ...queryOptions,
  });
  const channelsQuery = useQuery<NotificationChannelStub[]>({
    queryKey: ["dash-notification-channels", orgId],
    queryFn: async () =>
      listFromResponse<NotificationChannelStub>(
        await api.get("notifications/channels/"),
      ),
    staleTime: 60_000,
  });
  const performanceQuery = useQuery<GlobalPerformance>({
    queryKey: ["dash-global-perf", orgId, timeRange, perfScope],
    queryFn: async () =>
      (
        await api.get("monitoring/global-performance/", {
          params: { period: timeRange, scope: perfScope },
        })
      ).data?.data,
    ...queryOptions,
  });

  const source = useMemo<DashboardSourceData>(
    () => ({
      monitoring: monitoringQuery.data ?? [],
      apiChecks: apiQuery.data ?? [],
      ssl: sslQuery.data ?? [],
      domains: domainQuery.data ?? [],
      dns: dnsQuery.data ?? [],
      security: securityQuery.data ?? [],
      alerts: alertsQuery.data ?? [],
      incidents: incidentsQuery.data ?? [],
      agents: agentsQuery.data ?? [],
    }),
    [
      monitoringQuery.data,
      apiQuery.data,
      sslQuery.data,
      domainQuery.data,
      dnsQuery.data,
      securityQuery.data,
      alertsQuery.data,
      incidentsQuery.data,
      agentsQuery.data,
    ],
  );

  const allItems = useMemo(() => buildDashboardItems(source), [source]);
  const attentionItems = useMemo(
    () => allItems.filter(isAttentionItem),
    [allItems],
  );
  const visibleItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (filters.view === "attention" && !isAttentionItem(item))
          return false;
        if (filters.health && item.health !== filters.health) return false;
        if (filters.module && item.module !== filters.module) return false;
        return true;
      }),
    [allItems, filters],
  );

  const activityEvents = useMemo(() => {
    const cutoff = Date.now() - rangeMilliseconds[timeRange];
    return buildDashboardActivityEvents(source, auditQuery.data ?? []).filter(
      (event) => event.occurredAt >= cutoff,
    );
  }, [source, auditQuery.data, timeRange]);

  const queryList = useMemo(
    () => [
      monitoringQuery,
      apiQuery,
      sslQuery,
      domainQuery,
      dnsQuery,
      securityQuery,
      alertsQuery,
      incidentsQuery,
      agentsQuery,
      auditQuery,
      performanceQuery,
    ],
    [
      monitoringQuery,
      apiQuery,
      sslQuery,
      domainQuery,
      dnsQuery,
      securityQuery,
      alertsQuery,
      incidentsQuery,
      agentsQuery,
      auditQuery,
      performanceQuery,
    ],
  );

  const hasTelemetryError = queryList.some((query) => query.isError);
  const hasOperationalStateError = [
    monitoringQuery,
    apiQuery,
    sslQuery,
    domainQuery,
    dnsQuery,
    securityQuery,
    agentsQuery,
  ].some((query) => query.isError);
  const isStateLoading = [
    monitoringQuery,
    apiQuery,
    sslQuery,
    domainQuery,
    dnsQuery,
    securityQuery,
    alertsQuery,
    incidentsQuery,
    agentsQuery,
  ].some((query) => query.isLoading);

  const operationalItems = allItems.filter(
    (item) => item.type !== "alert" && item.type !== "incident",
  );
  const healthCounts = {
    healthy: operationalItems.filter((item) => item.health === "healthy").length,
    degraded: operationalItems.filter((item) => item.health === "degraded")
      .length,
    down: operationalItems.filter((item) => item.health === "down").length,
    unknown: operationalItems.filter((item) => item.health === "unknown").length,
  };
  const healthScore =
    !hasOperationalStateError && operationalItems.length
      ? Math.round((healthCounts.healthy / operationalItems.length) * 100)
      : null;

  const criticalCount = attentionItems.filter(
    (item) => item.severity === "critical",
  ).length;

  const viewAttention = () => {
    setFilters((current) => ({
      ...current,
      view: "attention",
      health: null,
      module: null,
    }));
    requestAnimationFrame(() =>
      document.getElementById("dashboard-inbox")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      }),
    );
  };

  // Real preventive data per module (shown when module has 0 attention items)
  const services = useMemo(() => {
    const keys: ServiceModuleKey[] = [
      "monitoring",
      "api",
      "ssl",
      "dns",
      "domain",
      "security",
      "agent",
    ];
    const queries = {
      monitoring: monitoringQuery,
      api: apiQuery,
      ssl: sslQuery,
      dns: dnsQuery,
      domain: domainQuery,
      security: securityQuery,
      agent: agentsQuery,
    };

    const preventiveFor = (key: ServiceModuleKey): string | undefined => {
      if (key === "monitoring") {
        const p95 = performanceQuery.data?.summary.p95_by_module?.uptime;
        if (p95 != null) return `p95 ${p95} ms`;
        const lats = source.monitoring
          .map((t) => t.last_latency)
          .filter((v): v is number => v != null);
        if (lats.length) {
          const avg = Math.round(lats.reduce((a, b) => a + b, 0) / lats.length);
          return `latencia ${avg} ms`;
        }
        return undefined;
      }
      if (key === "api") {
        const p95 = performanceQuery.data?.summary.p95_by_module?.api;
        if (p95 != null) return `p95 ${p95} ms`;
        const p95s = source.apiChecks
          .map((t) => t.p95_latency_24h)
          .filter((v): v is number => v != null);
        if (p95s.length) return `p95 ${Math.round(Math.max(...p95s))} ms`;
        return undefined;
      }
      if (key === "ssl") {
        const days = source.ssl
          .map((c) => c.days_remaining)
          .filter((v): v is number => v != null);
        if (days.length) return `próximo en ${Math.min(...days)} d`;
        return undefined;
      }
      if (key === "domain") {
        const days = source.domains
          .map((d) => d.effective_days_until_expiration ?? d.days_until_expiration)
          .filter((v): v is number => v != null);
        if (days.length) return `próximo en ${Math.min(...days)} d`;
        return undefined;
      }
      if (key === "dns") {
        const changed = source.dns
          .map((r) => r.last_change_at)
          .filter((v): v is string => Boolean(v))
          .sort()
          .reverse()[0];
        const age = relativeAgeShort(changed);
        return age ? `cambio ${age}` : "sin cambios";
      }
      if (key === "security") {
        const scores = source.security
          .map((s) => s.last_score)
          .filter((v): v is number => v != null);
        if (scores.length) {
          const avg = Math.round(
            scores.reduce((a, b) => a + b, 0) / scores.length,
          );
          return `score prom. ${avg}/100`;
        }
        return undefined;
      }
      if (key === "agent") {
        const totalLan = source.agents.reduce(
          (sum, a) => sum + (a.assigned_targets_count ?? 0),
          0,
        );
        return totalLan > 0
          ? `${totalLan} ${totalLan === 1 ? "monitor interno" : "monitores internos"}`
          : "sin monitores";
      }
      return undefined;
    };

    return Object.fromEntries(
      keys.map((key) => {
        const resources = operationalItems.filter((item) => item.module === key);
        return [
          key,
          {
            count: resources.filter((item) => item.health === "healthy").length,
            total: resources.length,
            attention: resources.filter(isAttentionItem).length,
            degraded: resources.filter((item) => item.health === "degraded")
              .length,
            down: resources.filter((item) => item.health === "down").length,
            unknown: resources.filter((item) => item.health === "unknown")
              .length,
            unavailable: queries[key].isError,
            loading: queries[key].isLoading,
            preventiveLabel: preventiveFor(key),
          } satisfies ServiceCategoryMetric,
        ];
      }),
    ) as Record<ServiceModuleKey, ServiceCategoryMetric>;
  }, [
    monitoringQuery,
    apiQuery,
    sslQuery,
    dnsQuery,
    domainQuery,
    securityQuery,
    agentsQuery,
    operationalItems,
    source,
    performanceQuery.data?.summary.p95_by_module,
  ]);

  const refetchAll = useCallback(async () => {
    setIsRefreshing(true);
    const results = await Promise.all(
      [...queryList, subscriptionQuery, channelsQuery].map((query) =>
        query.refetch(),
      ),
    );
    const failed = results.some((result) => result.isError);
    notify(
      failed
        ? "Actualización parcial: uno o más módulos no respondieron."
        : "Datos guardados actualizados.",
      failed ? "error" : "success",
    );
    setIsRefreshing(false);
  }, [queryList, subscriptionQuery, channelsQuery, notify]);

  const scanMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      const config = scanConfig(item);
      if (!config) {
        throw new Error(
          "Este recurso no admite comprobación manual desde aquí.",
        );
      }
      setPendingKey(item.key);
      const response = await api.post(`${config.endpoint}/${item.id}/scan/`);
      const queued = response.data?.data as QueuedScan;
      return waitForFreshScan<DashboardRawItem>(
        queued,
        async () =>
          (await api.get(`${config.endpoint}/${item.id}/`)).data
            ?.data as DashboardRawItem,
        config.timestamp,
      );
    },
    onSuccess: (fresh) => {
      void queryClient.invalidateQueries({ queryKey: ["dash-monitoring", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-api-checks", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-ssl", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-domains", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-dns-records", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-sec-headers", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-global-perf", orgId] });
      notify(
        fresh
          ? "Comprobación completada y datos actualizados."
          : "Comprobación en cola; el resultado aparecerá al completarse.",
        fresh ? "success" : "info",
      );
    },
    onError: (error: unknown) =>
      notify(
        apiFailure(error).response?.data.message ||
          "No fue posible ejecutar la comprobación.",
        apiFailure(error).response?.status === 429 ? "info" : "error",
      ),
    onSettled: () => setPendingKey(null),
  });

  const acknowledgeMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      const alertId = item.type === "alert" ? item.id : item.linkedAlertId;
      if (!alertId) throw new Error("Sin alerta activa vinculada.");
      setPendingKey(item.key);
      return api.patch(`alerts/${alertId}/`, { status: "acknowledged" });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dash-active-alerts", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-audit", orgId] });
      setSelectedItem(null);
      notify("Alerta reconocida.", "success");
    },
    onError: () => notify("No fue posible reconocer la alerta.", "error"),
    onSettled: () => setPendingKey(null),
  });

  const snoozeMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      const alertId = item.type === "alert" ? item.id : item.linkedAlertId;
      if (!alertId) throw new Error("Sin alerta activa vinculada.");
      setPendingKey(item.key);
      return api.post(`alerts/${alertId}/snooze/`, { minutes: 60 });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dash-active-alerts", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-audit", orgId] });
      setSelectedItem(null);
      notify("Alerta silenciada por 1 hora.", "success");
    },
    onError: () => notify("No fue posible silenciar la alerta.", "error"),
    onSettled: () => setPendingKey(null),
  });

  const createIncidentMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      setPendingKey(item.key);
      if (item.type === "alert") {
        return api.post(`alerts/${item.id}/create-incident/`);
      }
      if (item.linkedAlertId) {
        return api.post(`alerts/${item.linkedAlertId}/create-incident/`);
      }
      return api.post("incidents/", {
        title: `${item.title} · ${item.statusLabel}`,
        description: `${item.moduleLabel}: ${item.reason} (${item.subtitle})`,
        priority: item.severity === "critical" ? "critical" : "high",
        impacted_service: item.title,
        target_type: item.type,
        target_id: item.id,
        assigned_to: user?.id ?? null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dash-open-incidents", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-active-alerts", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["dash-audit", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["org-nav-summary", orgId] });
      setSelectedItem(null);
      notify("Incidente creado y asignado.", "success");
    },
    onError: (error: unknown) =>
      notify(
        apiFailure(error).message || "No fue posible abrir el incidente.",
        "error",
      ),
    onSettled: () => setPendingKey(null),
  });

  const setHealthFilter = (health: DashboardFilterState["health"]) =>
    setFilters((current) => ({
      ...current,
      health,
      view: health === "healthy" ? "all" : current.view,
    }));
  const setModuleFilter = (module: DashboardModuleFilter | null) =>
    setFilters((current) => ({ ...current, module }));
  const openModule = (path: string) => navigate(path);

  const hasNoNotificationDestinations =
    channelsQuery.isSuccess &&
    (channelsQuery.data?.filter((c) => c.enabled !== false).length ?? 0) === 0;

  return (
    <div className="space-y-4 pb-6" data-testid="dashboard-page">
      {/* 1. Header */}
      <NOCDashboardHeader
        onRefreshAll={refetchAll}
        isRefreshing={isRefreshing}
        timeRange={timeRange}
        onTimeRangeChange={setTimeRange}
        hasTelemetryError={hasTelemetryError}
        isLoading={isStateLoading}
        totalTargets={operationalItems.length}
        downCount={healthCounts.down}
        degradedCount={healthCounts.degraded}
        attentionCount={attentionItems.length}
      />

      {notification && (
        <div
          role="status"
          className={`fixed right-5 top-5 z-[70] flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 shadow-2xl ${
            notification.type === "success"
              ? "border-accent-green/40 bg-bg-card text-accent-green"
              : notification.type === "error"
                ? "border-accent-red/40 bg-bg-card text-accent-red"
                : "border-accent-blue/40 bg-bg-card text-accent-blue"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle2 size={16} />
          ) : notification.type === "error" ? (
            <AlertTriangle size={16} />
          ) : (
            <Info size={16} />
          )}
          <span className="text-xs text-text-main">{notification.message}</span>
          <button type="button" onClick={() => setNotification(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Global banners */}
      <div className="space-y-1.5">
        <TrialStatusBanner />
        <TwoFactorReminderBanner />

        {hasNoNotificationDestinations && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-amber-200">
              <BellOff size={14} className="text-amber-400 shrink-0" />
              <span>
                Sin destinos de notificación configurados · Nadie recibirá alertas si un servicio cae.
              </span>
            </span>
            <Link
              to="/notifications"
              className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:text-amber-100 shrink-0"
            >
              <span>Agregar destino</span>
              <ArrowRight size={13} />
            </Link>
          </div>
        )}

        {hasTelemetryError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2 text-xs text-amber-300">
            Telemetría parcial: Sentinel mantiene visibles los módulos disponibles y marca los datos faltantes.
          </div>
        )}
      </div>

      {canSetup &&
        !isStateLoading &&
        operationalItems.length === 0 &&
        !hasTelemetryError && (
          <div className="rounded-2xl border border-accent-green/30 bg-gradient-to-r from-accent-green/10 to-bg-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wider text-accent-green">
                <Sparkles size={12} />
                Primeros pasos
              </span>
              <h3 className="mt-1 text-base font-semibold text-text-main">
                Activa la observabilidad de tu infraestructura
              </h3>
              <p className="mt-1 text-xs text-text-muted">
                Agrega un sitio, API o servicio para comenzar a recibir estado operativo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuickStartWizard(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent-green px-5 py-2.5 text-xs font-semibold text-black cursor-pointer"
            >
              <Rocket size={15} />
              Crear primer monitor
            </button>
          </div>
        )}

      {/* 2. Executive KPIs */}
      <NOCExecutiveKpis
        healthScore={healthScore}
        totalTargets={operationalItems.length}
        healthyTargets={healthCounts.healthy}
        degradedTargets={healthCounts.degraded}
        downTargets={healthCounts.down}
        unknownTargets={healthCounts.unknown}
        availability={performanceQuery.data?.summary.avg_uptime ?? null}
        operationalPercentage={
          performanceQuery.data?.summary.operational_percentage ?? null
        }
        p95LatencyMs={
          performanceQuery.data?.summary.p95_latency ??
          performanceQuery.data?.summary.avg_latency ??
          null
        }
        p95ByModule={performanceQuery.data?.summary.p95_by_module}
        availabilityByModule={
          performanceQuery.data?.summary.availability_by_module
        }
        scope={perfScope}
        onScopeChange={setPerfScope}
        attentionCount={attentionItems.length}
        criticalAttentionCount={criticalCount}
        activeIncidentsCount={source.incidents.length}
        period={timeRange}
        onAttention={viewAttention}
        telemetryPoints={performanceQuery.data?.points}
        isLoading={isStateLoading}
      />

      {/* 3. Module Strip (acts as interactive filter for Inbox below) */}
      <NOCServicesBar
        services={services}
        selectedModule={filters.module}
        onModuleSelect={setModuleFilter}
      />

      {/* 4. Actionable Workspace: Necesita atención (left) + Actividad (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-7 min-w-0">
          <NOCOperationalInbox
            items={visibleItems}
            total={visibleItems.length}
            filters={filters}
            loading={isStateLoading}
            partialError={hasTelemetryError}
            canManage={canManage}
            pendingKey={pendingKey}
            onViewChange={(view) =>
              setFilters((current) => ({ ...current, view }))
            }
            onClearHealth={() => setHealthFilter(null)}
            onClearModule={() => setModuleFilter(null)}
            onSelect={setSelectedItem}
            onScan={(item) => scanMutation.mutate(item)}
            onAcknowledge={(item) => acknowledgeMutation.mutate(item)}
            onSnooze={(item) => snoozeMutation.mutate(item)}
            onCreateIncident={(item) => createIncidentMutation.mutate(item)}
            onNavigate={openModule}
          />
        </div>
        <div className="xl:col-span-5 min-w-0">
          <NOCRecentActivityFeed
            events={activityEvents}
            loading={isStateLoading || auditQuery.isLoading}
            partialError={hasTelemetryError}
            onNavigate={openModule}
          />
        </div>
      </div>

      {/* 5. Compressed Trends Section at bottom */}
      <NOCPerformanceSection
        outcomes={
          performanceQuery.isError ? undefined : performanceQuery.data?.summary
        }
        timeRange={timeRange}
        scope={perfScope}
        checksPerMinute={
          performanceQuery.data?.summary.total_checks
            ? performanceQuery.data.summary.checks_per_minute
            : null
        }
        historicalData={performanceQuery.data?.points}
        isLoading={performanceQuery.isLoading}
        isError={performanceQuery.isError}
      />

      {/* Detail Drawer */}
      <NOCDrawer
        isOpen={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.title ?? ""}
        subtitle={selectedItem?.subtitle}
        statusBadge={
          selectedItem && (
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                selectedItem.severity === "critical"
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                  : selectedItem.severity === "warning"
                    ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                    : selectedItem.severity === "healthy"
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      : "border-border-base text-text-dim"
              }`}
            >
              {selectedItem.statusLabel}
            </span>
          )
        }
        headerActions={
          selectedItem && (
            <button
              type="button"
              onClick={() => openModule(selectedItem.detailPath)}
              className="inline-flex items-center gap-1.5 rounded-full border border-accent-green/30 bg-accent-green/10 px-3 py-1.5 text-xs font-semibold text-accent-green cursor-pointer"
            >
              Abrir en {selectedItem.chipLabel} <ExternalLink size={12} />
            </button>
          )
        }
        quickKpis={
          selectedItem && (
            <div className="grid grid-cols-2 gap-2">
              {selectedItem.details.map((detail) => (
                <div
                  key={detail.label}
                  className="rounded-xl border border-border-base/60 bg-bg-dark/70 p-2.5"
                >
                  <span className="block text-[11px] text-text-dim">
                    {detail.label}
                  </span>
                  <strong className="mt-0.5 block truncate text-xs text-text-main">
                    {detail.value}
                  </strong>
                </div>
              ))}
            </div>
          )
        }
        footerActions={
          selectedItem && (
            <>
              {canManage && selectedItem.canScan && (
                <ScanAction
                  resource={
                    selectedItem.raw as {
                      id: string;
                      scan_availability?: import("../types/scan").ScanAvailability;
                    }
                  }
                  route={scanResourceRoutes[selectedItem.type] || ""}
                  pending={pendingKey === selectedItem.key}
                  onScan={() => scanMutation.mutateAsync(selectedItem)}
                />
              )}
              {canManage &&
                (selectedItem.type === "alert" ||
                  Boolean(selectedItem.linkedAlertId)) && (
                  <>
                    <button
                      type="button"
                      onClick={() => acknowledgeMutation.mutate(selectedItem)}
                      className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      Reconocer
                    </button>
                    <button
                      type="button"
                      onClick={() => snoozeMutation.mutate(selectedItem)}
                      className="rounded-xl border border-border-base bg-bg-dark px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main cursor-pointer"
                    >
                      Silenciar 1 h
                    </button>
                  </>
                )}
              {canManage &&
                selectedItem.type !== "incident" &&
                !selectedItem.linkedIncidentId &&
                (selectedItem.severity === "critical" ||
                  selectedItem.severity === "warning") && (
                  <button
                    type="button"
                    onClick={() => createIncidentMutation.mutate(selectedItem)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                  >
                    <AlertOctagon size={13} />
                    <span>Abrir incidente</span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => openModule(selectedItem.detailPath)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent-green px-4 py-2 text-xs font-semibold text-black cursor-pointer"
              >
                Ver detalle <ArrowRight size={13} />
              </button>
            </>
          )
        }
        maxWidthClass="max-w-xl"
      >
        {selectedItem && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-border-base bg-bg-dark/60 p-4 space-y-1">
              <p className="text-[11px] font-medium text-text-dim">
                Motivo actual
              </p>
              <h4 className="text-sm font-semibold text-text-main">
                {selectedItem.reason}
              </h4>
              <p className="text-xs text-text-muted break-all">
                {selectedItem.subtitle}
              </p>
            </div>
            <div className="rounded-2xl border border-border-base p-4">
              <dl className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-4">
                  <dt className="text-text-dim">Módulo</dt>
                  <dd className="font-medium text-text-main">
                    {selectedItem.moduleLabel}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-text-dim">Identificador</dt>
                  <dd className="font-mono text-text-muted">{selectedItem.id}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-text-dim">Última señal</dt>
                  <dd className="text-text-main">
                    {selectedItem.occurredAt
                      ? new Date(selectedItem.occurredAt).toLocaleString(
                          "es-GT",
                        )
                      : "Sin datos"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </NOCDrawer>

      <QuickStartWizardModal
        isOpen={showQuickStartWizard && canSetup}
        onClose={closeOnboarding}
        onComplete={() => {
          localStorage.setItem(onboardingKey, "completed");
          setShowQuickStartWizard(false);
        }}
      />
    </div>
  );
}
