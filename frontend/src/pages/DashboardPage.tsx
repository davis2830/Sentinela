import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe2,
  Info,
  Lock,
  Rocket,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { apiFailure } from "../services/errors";
import { useConnectivityRefresh } from "../hooks/useConnectivityRefresh";
import { useAuthStore } from "../store/authStore";
import TrialStatusBanner from "../components/common/TrialStatusBanner";
import TwoFactorReminderBanner from "../components/common/TwoFactorReminderBanner";
import QuickStartWizardModal from "../components/onboarding/QuickStartWizardModal";
import DashboardHeader from "../components/dashboard/DashboardHeader";
import DashboardKpiStrip from "../components/dashboard/DashboardKpiStrip";
import DashboardModuleStrip from "../components/dashboard/DashboardModuleStrip";
import DashboardAttentionList from "../components/dashboard/DashboardAttentionList";
import DashboardRecentChanges from "../components/dashboard/DashboardRecentChanges";
import DashboardCharts from "../components/dashboard/DashboardCharts";
import DashboardExpiringList from "../components/dashboard/DashboardExpiringList";
import type {
  DashboardAttentionItem,
  DashboardModuleKey,
  DashboardPayload,
  DashboardRange,
} from "../types/dashboard";

const SCAN_ENDPOINTS: Partial<Record<DashboardModuleKey | "incident", string>> = {
  uptime: "monitoring",
  api: "api-checks",
  ssl: "ssl-certificates",
  dns: "dns-records",
  domain: "domains",
  security: "security-headers",
};

const INCIDENT_TARGET_TYPE: Record<DashboardModuleKey | "incident", string> = {
  uptime: "monitoring",
  api: "api_check",
  ssl: "ssl",
  dns: "dns",
  domain: "domain",
  security: "security_headers",
  guardian: "agent_probe",
  incident: "monitoring",
};

interface ToastState {
  type: "success" | "error" | "info";
  message: string;
  linkTo?: string;
  linkLabel?: string;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        <div className="h-7 w-64 rounded-lg bg-bg-card border border-border-base/60" />
        <div className="h-8 w-56 rounded-xl bg-bg-card border border-border-base/60" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[92px] rounded-2xl bg-bg-card border border-border-base/60"
          />
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <div
            key={i}
            className="h-[74px] rounded-xl bg-bg-card border border-border-base/60"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 h-[280px] rounded-2xl bg-bg-card border border-border-base/60" />
        <div className="lg:col-span-5 h-[280px] rounded-2xl bg-bg-card border border-border-base/60" />
      </div>
      <div className="h-[260px] rounded-2xl bg-bg-card border border-border-base/60" />
    </div>
  );
}

export default function DashboardPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const orgId = user?.organization?.id ?? "default";
  const canManage = Boolean(user?.is_staff);
  const autoRefresh = useConnectivityRefresh();

  const [range, setRange] = useState<DashboardRange>("6h");
  const [activeModule, setActiveModule] = useState<DashboardModuleKey | null>(
    null,
  );
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [showQuickStartWizard, setShowQuickStartWizard] = useState(false);

  const onboardingKey = `sentinela_onboarding_seen_${orgId}`;

  const notify = useCallback(
    (
      message: string,
      type: ToastState["type"] = "info",
      linkTo?: string,
      linkLabel?: string,
    ) => {
      setToast({ message, type, linkTo, linkLabel });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const dashboardQueryKey = useMemo(
    () => ["unified-dashboard", orgId, range, activeModule] as const,
    [orgId, range, activeModule],
  );

  const dashboardQuery = useQuery<DashboardPayload>({
    queryKey: dashboardQueryKey,
    queryFn: async () => {
      const params = new URLSearchParams({ range });
      if (activeModule) params.set("module", activeModule);
      const res = await api.get(`dashboard/?${params.toString()}`);
      return res.data?.data as DashboardPayload;
    },
    refetchInterval: autoRefresh.refetchInterval,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
    retry: 1,
  });

  const data = dashboardQuery.data;

  // Show onboarding modal once for brand-new organizations with 0 resources
  useEffect(() => {
    if (!canManage || !data || data.status !== "empty") return;
    const seen = localStorage.getItem(onboardingKey);
    if (!seen) {
      setShowQuickStartWizard(true);
    }
  }, [canManage, data, onboardingKey]);

  const closeOnboarding = () => {
    localStorage.setItem(onboardingKey, "dismissed");
    setShowQuickStartWizard(false);
  };

  const forceRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      const params = new URLSearchParams({ range, refresh: "1" });
      if (activeModule) params.set("module", activeModule);
      const res = await api.get(`dashboard/?${params.toString()}`);
      const fresh = res.data?.data as DashboardPayload;
      queryClient.setQueryData(dashboardQueryKey, fresh);
      void queryClient.invalidateQueries({
        queryKey: ["org-nav-summary", orgId],
      });
    } catch (error) {
      notify(
        apiFailure(error).message || "No fue posible actualizar el panel.",
        "error",
      );
    } finally {
      setIsManualRefreshing(false);
    }
  }, [range, activeModule, queryClient, dashboardQueryKey, orgId, notify]);

  const scanMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      const endpoint = SCAN_ENDPOINTS[item.module];
      if (!endpoint) throw new Error("Este módulo no admite escaneo manual.");
      setPendingKey(`${item.module}:${item.id}`);
      return api.post(`${endpoint}/${item.id}/scan/`);
    },
    onSuccess: (_res, item) => {
      notify(`Comprobación iniciada para ${item.name}.`, "success");
      window.setTimeout(() => {
        void forceRefresh();
      }, 1500);
    },
    onError: (error: unknown) =>
      notify(
        apiFailure(error).message || "No fue posible ejecutar la comprobación.",
        "error",
      ),
    onSettled: () => setPendingKey(null),
  });

  const acknowledgeMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      setPendingKey(`${item.module}:${item.id}`);
      return api.post("dashboard/acknowledge/", {
        module: item.module,
        resource_id: item.id,
        alert_id: item.alert_id,
        incident_id: item.incident_id,
      });
    },
    onSuccess: (_res, item) => {
      notify(`${item.name} marcado como reconocido.`, "success");
      void forceRefresh();
    },
    onError: (error: unknown) =>
      notify(
        apiFailure(error).message || "No fue posible reconocer el elemento.",
        "error",
      ),
    onSettled: () => setPendingKey(null),
  });

  const openIncidentMutation = useMutation({
    mutationFn: async (item: DashboardAttentionItem) => {
      setPendingKey(`${item.module}:${item.id}`);
      if (item.alert_id) {
        return api.post(`alerts/${item.alert_id}/create-incident/`);
      }
      return api.post("incidents/", {
        title: `${item.name} · ${item.state_reason}`,
        description: `Incidente abierto desde el Panel principal (${item.module}): ${item.state_reason}`,
        priority: item.state === "down" ? "critical" : "high",
        impacted_service: item.name,
        target_type: INCIDENT_TARGET_TYPE[item.module],
        target_id: item.id,
        assigned_to: user?.id ?? null,
      });
    },
    onSuccess: (res) => {
      const createdId = res?.data?.data?.id ?? res?.data?.id;
      notify(
        "Incidente creado.",
        "success",
        createdId ? `/incidents?id=${createdId}` : "/incidents",
        "Ver",
      );
      void forceRefresh();
    },
    onError: (error: unknown) =>
      notify(
        apiFailure(error).message || "No fue posible abrir el incidente.",
        "error",
      ),
    onSettled: () => setPendingKey(null),
  });

  if (dashboardQuery.isLoading && !data) {
    return (
      <div className="pb-6" data-testid="dashboard-page">
        <DashboardSkeleton />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="pb-6 space-y-4" data-testid="dashboard-page">
        <div className="rounded-2xl border border-down/40 bg-bg-card p-6 space-y-3">
          <div className="flex items-center gap-2 text-down text-sm font-semibold">
            <AlertTriangle size={16} />
            <span>No se pudo cargar el Panel principal</span>
          </div>
          <p className="text-xs text-text-muted">
            {apiFailure(dashboardQuery.error).message ||
              "Error de conexión con el servidor."}
          </p>
          <button
            type="button"
            onClick={() => void dashboardQuery.refetch()}
            className="px-3.5 py-2 rounded-xl bg-accent-green text-accent-fg text-xs font-semibold cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const activeModuleLabel =
    data.modules.find((m) => m.key === activeModule)?.label ?? null;

  return (
    <div className="space-y-4 pb-6" data-testid="dashboard-page">
      {/* Toast feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 top-5 z-[70] flex max-w-sm items-center gap-3 rounded-xl border px-4 py-3 shadow-2xl ${toast.type === "success"
            ? "border-accent-green/40 bg-bg-card text-accent-green"
            : toast.type === "error"
              ? "border-down/40 bg-bg-card text-down"
              : "border-border-accent bg-bg-card text-text-main"
            }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 size={15} className="shrink-0" />
          ) : toast.type === "error" ? (
            <AlertTriangle size={15} className="shrink-0" />
          ) : (
            <Info size={15} className="shrink-0" />
          )}
          <span className="text-xs text-text-main">{toast.message}</span>
          {toast.linkTo && toast.linkLabel && (
            <Link
              to={toast.linkTo}
              className="text-xs font-semibold text-accent-green hover:underline whitespace-nowrap"
            >
              {toast.linkLabel}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-text-dim hover:text-text-main cursor-pointer !min-h-0 !min-w-0"
            aria-label="Cerrar aviso"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* 1. Header + global banners (max 2: scheduler stopped + no destinations) */}
      <DashboardHeader
        data={data}
        range={range}
        onRangeChange={setRange}
        onRefresh={() => void forceRefresh()}
        isRefreshing={isManualRefreshing || dashboardQuery.isFetching}
        isStaleError={dashboardQuery.isError}
        staleSinceMs={data.generated_at}
      />

      {/* Account-level banners (2FA reminder hidden during active incidents/outages) */}
      <div className="space-y-1.5">
        <TrialStatusBanner />
        <TwoFactorReminderBanner
          suppress={data.status !== "operational" && data.status !== "empty"}
        />
      </div>

      {/* Empty / brand-new account onboarding (no empty charts) */}
      {data.status === "empty" ? (
        <section className="rounded-2xl border border-border-base bg-bg-card p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5 max-w-xl">
            <div className="inline-flex items-center gap-2 text-accent-green text-xs font-semibold">
              <Rocket size={15} />
              <span>Empieza a monitorear</span>
            </div>
            <h2 className="text-lg font-bold text-text-main">
              Empieza agregando tu primer recurso
            </h2>
            <p className="text-xs text-text-muted leading-relaxed">
              Cuando registres un servicio, certificado o dominio, aquí verás su
              estado en tiempo real, disponibilidad, latencia p50/p95 y próximos
              vencimientos.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Link
              to="/monitoring"
              className="rounded-xl border border-border-base bg-bg-dark/60 p-4 hover:border-accent-green/50 transition-colors space-y-1.5 group"
            >
              <div className="flex items-center justify-between text-accent-green">
                <Activity size={16} />
                <ArrowRight
                  size={13}
                  className="opacity-60 group-hover:translate-x-0.5 transition-transform"
                />
              </div>
              <div className="text-xs font-semibold text-text-main">
                Agregar monitor Uptime
              </div>
              <p className="text-[11px] text-text-dim">
                Vigila sitios web, APIs, puertos TCP o ICMP.
              </p>
            </Link>

            <Link
              to="/ssl"
              className="rounded-xl border border-border-base bg-bg-dark/60 p-4 hover:border-accent-green/50 transition-colors space-y-1.5 group"
            >
              <div className="flex items-center justify-between text-accent-green">
                <Lock size={16} />
                <ArrowRight
                  size={13}
                  className="opacity-60 group-hover:translate-x-0.5 transition-transform"
                />
              </div>
              <div className="text-xs font-semibold text-text-main">
                Agregar certificado SSL
              </div>
              <p className="text-[11px] text-text-dim">
                Controla vigencia TLS, cadena y protocolo antes de vencer.
              </p>
            </Link>

            <Link
              to="/domains"
              className="rounded-xl border border-border-base bg-bg-dark/60 p-4 hover:border-accent-green/50 transition-colors space-y-1.5 group"
            >
              <div className="flex items-center justify-between text-accent-green">
                <Globe2 size={16} />
                <ArrowRight
                  size={13}
                  className="opacity-60 group-hover:translate-x-0.5 transition-transform"
                />
              </div>
              <div className="text-xs font-semibold text-text-main">
                Agregar dominio
              </div>
              <p className="text-[11px] text-text-dim">
                Recibe avisos de expiración RDAP, EPP y nameservers.
              </p>
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* 2. Four KPIs */}
          <DashboardKpiStrip
            kpis={data.kpis}
            range={range}
            primaryStoppedGap={data.context.primary_stopped_gap}
          />

          {/* 3. Seven-module strip (clickable filter) */}
          <DashboardModuleStrip
            modules={data.modules}
            activeModule={activeModule}
            onSelectModule={setActiveModule}
          />

          {/* 4 & 5. Balanced 2-column grid: Left (Attention + Upcoming Expirations), Right (Recent Changes <= 6) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 space-y-4">
              <DashboardAttentionList
                items={data.attention}
                activeModule={activeModule}
                activeModuleLabel={activeModuleLabel}
                onClearModule={() => setActiveModule(null)}
                totalResources={data.kpis.total}
                lastCheckAt={data.context.last_check_at}
                canManage={canManage}
                pendingKey={pendingKey}
                onScan={(item) => scanMutation.mutate(item)}
                onAcknowledge={(item) => acknowledgeMutation.mutate(item)}
                onOpenIncident={(item) => openIncidentMutation.mutate(item)}
              />

              <DashboardExpiringList
                items={data.expiring}
                nextBeyond90d={data.next_expiring_beyond_90d}
              />
            </div>

            <div className="lg:col-span-5">
              <DashboardRecentChanges events={data.changes} range={range} />
            </div>
          </div>

          {/* 6. Full-width synchronized charts: Proportional StatusBar + LatencyBand with spikes & event markers */}
          <DashboardCharts
            series={data.series}
            range={range}
            bucketSeconds={data.bucket_seconds}
            latencyLimitMs={data.latency_limit_ms}
            activeModule={activeModule}
            events={data.changes}
          />
        </>
      )}

      <QuickStartWizardModal
        isOpen={showQuickStartWizard && canManage}
        onClose={closeOnboarding}
        onComplete={() => {
          localStorage.setItem(onboardingKey, "completed");
          setShowQuickStartWizard(false);
          void forceRefresh();
        }}
      />
    </div>
  );
}
