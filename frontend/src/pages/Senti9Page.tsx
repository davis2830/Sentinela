import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Loader2,
  Plus,
  Radio,
  Server,
  Sparkles,
} from "lucide-react";
import { api } from "../services/api";
import { NOCPageHeader } from "../components/common/noc";
import {
  ReadFailure,
  DirectoryPagination,
} from "../components/common/DirectoryState";
import ModalSurface from "../components/common/ModalSurface";
import UpgradePlanModal from "../components/organization/UpgradePlanModal";
import CreateProbeModal from "../components/monitoring/CreateProbeModal";
import { Senti9InstallGuide } from "../components/monitoring/Senti9Installation";
import { useCapability } from "../hooks/useCapability";
import Senti9Toolbar from "../components/monitoring/Senti9Toolbar";
import Senti9TableView, {
  type GuardianActionSection,
} from "../components/monitoring/Senti9TableView";
import Senti9CardGridView from "../components/monitoring/Senti9CardGridView";
import Senti9DetailDrawer from "../components/monitoring/Senti9DetailDrawer";
import Senti9Quota from "../components/monitoring/Senti9Quota";
import {
  useGuardians,
  type GuardianDensity,
  type GuardianGroupBy,
  type GuardianSignalRange,
  type GuardianSortField,
} from "../components/monitoring/useGuardians";
import { usePersistentViewMode } from "../hooks/usePersistentViewMode";
import { useConnectivityDirectory } from "../hooks/useConnectivityDirectory";
import { useConnectivityRefresh } from "../hooks/useConnectivityRefresh";
import { useAuthStore } from "../store/authStore";
import type { AgentProbe } from "../types/agent_probe";

export default function Senti9Page() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const admin = !!(user?.is_staff || user?.is_superuser);
  const canCreateMonitor = useCapability("monitoring.create");
  const [viewMode, setViewMode] = usePersistentViewMode("senti9", "table");

  const toggleMutation = useMutation({
    mutationFn: async (probe: AgentProbe) => {
      const nextEnabled = probe.enabled === false;
      return (
        await api.patch(`agent-probes/${probe.id}/`, {
          enabled: nextEnabled,
        })
      ).data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["agent-probes"] });
      void queryClient.invalidateQueries({ queryKey: ["agent-probe-detail"] });
      void queryClient.invalidateQueries({ queryKey: ["monitoring-targets"] });
    },
  });

  // Unified filters & table state (preserved across List <-> Card switch)
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [versionFilter, setVersionFilter] = useState("all");
  const [signalRangeFilter, setSignalRangeFilter] =
    useState<GuardianSignalRange>("all");
  const [groupBy, setGroupBy] = useState<GuardianGroupBy>("none");
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});
  const [sortField, setSortField] = useState<GuardianSortField>("status");
  const [sortAsc, setSortAsc] = useState(true);
  const [density, setDensity] = useState<GuardianDensity>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("sentinel_senti9_density");
      if (saved === "compact" || saved === "comfortable") return saved;
    }
    return "compact";
  });

  const handleDensityChange = (next: GuardianDensity) => {
    setDensity(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("sentinel_senti9_density", next);
    }
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSortChange = (field: GuardianSortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const [selected, setSelected] = useState<{
    id: string;
    section: GuardianActionSection;
  } | null>(null);
  const [panel, setPanel] = useState<"create" | "guide" | "upgrade" | null>(
    null,
  );
  const [pauseConfirm, setPauseConfirm] = useState<AgentProbe | null>(null);

  const handleToggleProbe = (probe: AgentProbe) => {
    if (probe.enabled === false) {
      // Reactivating is immediate and non-destructive
      toggleMutation.mutate(probe);
    } else {
      // Pausing stops LAN monitors -> confirm impact first
      setPauseConfirm(probe);
    }
  };

  const confirmPauseProbe = () => {
    if (!pauseConfirm) return;
    toggleMutation.mutate(pauseConfirm, {
      onSettled: () => setPauseConfirm(null),
    });
  };

  const refresh = useConnectivityRefresh();
  const quota = refresh.subscription?.usage?.private_agents;
  const atQuotaLimit = Boolean(
    quota && !quota.is_unlimited && quota.current >= quota.limit,
  );

  const directory = useConnectivityDirectory<AgentProbe>(
    "agent-probes/",
    "agent-probes",
    { search, lifecycle: "all" },
    refresh.refetchInterval,
    { pollMs: refresh.enabled ? 15000 : undefined },
  );

  const probes = directory.data || [];

  // Deep link support (?id=<probeId>) from Panel principal
  const [searchParams] = useSearchParams();
  const linkedProbeId =
    searchParams.get("id") ||
    searchParams.get("target") ||
    searchParams.get("resource");
  const openedLinkedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedProbeId) {
      openedLinkedRef.current = null;
      return;
    }
    if (openedLinkedRef.current !== linkedProbeId) {
      const match = probes.find((p) => p.id === linkedProbeId);
      if (match) {
        openedLinkedRef.current = linkedProbeId;
        setSelected({ id: match.id, section: "operation" });
      }
    }
  }, [linkedProbeId, probes]);

  const { summary, availableVersions, sortedProbes, groupedProbes } =
    useGuardians({
      probes,
      statusFilter,
      platformFilter,
      versionFilter,
      signalRangeFilter,
      sortField,
      sortAsc,
      groupBy,
    });

  const hasFilters =
    Boolean(search) ||
    statusFilter !== "all" ||
    platformFilter !== "all" ||
    versionFilter !== "all" ||
    signalRangeFilter !== "all";

  const clearAllFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setPlatformFilter("all");
    setVersionFilter("all");
    setSignalRangeFilter("all");
    setGroupBy("none");
  };

  const hasProbes = probes.length > 0;
  const showToolbar = hasProbes || hasFilters;
  const allInactiveOrRevoked =
    hasProbes &&
    !hasFilters &&
    summary.connectedCount === 0 &&
    summary.pendingCount === 0;
  const allRevoked =
    allInactiveOrRevoked && summary.revokedCount === summary.totalCount;

  const inactiveBreakdown = [
    summary.disconnectedCount > 0
      ? `${summary.disconnectedCount} ${summary.disconnectedCount === 1 ? "desconectado" : "desconectados"}`
      : null,
    summary.staleCount > 0 ? `${summary.staleCount} sin señal reciente` : null,
    summary.pausedCount > 0
      ? `${summary.pausedCount} ${summary.pausedCount === 1 ? "pausado" : "pausados"}`
      : null,
    summary.revokedCount > 0
      ? `${summary.revokedCount} ${summary.revokedCount === 1 ? "revocado" : "revocados"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="compact-workspace space-y-4 animate-in fade-in duration-200">
      {/* 1. Unified Header: Single CTA; quota hidden when unlimited; Guide shown as secondary link once guardians exist */}
      <NOCPageHeader
        title="Guardianes Senti9"
        badgeText="RED PRIVADA & ON-PREMISE"
        description="Monitorea servicios dentro de tu red sin abrir puertos."
        icon={<Radio size={22} className="text-accent-green" />}
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {quota && (
              <Senti9Quota
                quota={quota}
                onUpgrade={() => setPanel("upgrade")}
              />
            )}

            {hasProbes && (
              <button
                type="button"
                onClick={() => setPanel("guide")}
                title="Requisitos y guía de instalación de guardianes"
                aria-label="Guía de instalación"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-text-muted hover:text-text-main hover:bg-white/[0.04] transition-colors cursor-pointer !min-h-0"
              >
                <BookOpen size={13} />
                <span>Guía</span>
              </button>
            )}

            {admin &&
              (atQuotaLimit ? (
                <button
                  type="button"
                  onClick={() => setPanel("upgrade")}
                  title={
                    quota?.limit === 0
                      ? "Tu plan Starter no incluye guardianes Senti9. Mejora a Pro o Business para registrar guardianes privados."
                      : `Alcanzaste el límite de tu plan (${quota?.current} de ${quota?.limit} ${quota?.limit === 1 ? "guardián" : "guardianes"}). Mejora tu plan para registrar otro.`
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition-all cursor-pointer"
                >
                  <Sparkles size={15} className="shrink-0" />
                  <span className="hidden md:inline">
                    {quota?.limit === 0
                      ? "Disponible desde Pro · Mejorar plan"
                      : "Límite alcanzado · Mejorar plan"}
                  </span>
                  <span className="md:hidden">Mejorar plan</span>
                  <ArrowUpRight size={14} className="shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPanel("create")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold bg-accent-green hover:bg-accent-green/90 text-black transition-all shadow-md shadow-accent-green/20 cursor-pointer"
                >
                  <Plus size={16} />
                  <span>Registrar guardián</span>
                </button>
              ))}
          </div>
        }
      />

      {/* 2. Single-Row Unified Toolbar (hidden when 0 guardians and no active filters) */}
      {showToolbar && (
        <Senti9Toolbar
          summary={summary}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          platformFilter={platformFilter}
          onPlatformFilterChange={setPlatformFilter}
          versionFilter={versionFilter}
          onVersionFilterChange={setVersionFilter}
          availableVersions={availableVersions}
          signalRangeFilter={signalRangeFilter}
          onSignalRangeFilterChange={setSignalRangeFilter}
          groupBy={groupBy}
          onGroupByChange={setGroupBy}
          density={density}
          onDensityChange={handleDensityChange}
          search={search}
          onSearchChange={setSearch}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
        />
      )}

      {/* 3. Read Error Banner */}
      {directory.isError && (
        <div className="w-full max-w-[1400px] mx-auto">
          <ReadFailure stale={!!directory.data} retry={directory.refetch} />
        </div>
      )}

      {/* 3b. All guardians disconnected / paused / revoked warning banner */}
      {allInactiveOrRevoked && (
        <div
          role="status"
          className={`w-full max-w-[1400px] mx-auto rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
            allRevoked
              ? "border-border-base bg-bg-card text-text-muted"
              : "border-amber-500/35 bg-amber-500/10 text-amber-200"
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle
              size={15}
              className={
                allRevoked
                  ? "text-text-dim shrink-0 mt-0.5"
                  : "text-amber-400 shrink-0 mt-0.5"
              }
            />
            <div className="space-y-0.5 min-w-0">
              <p className="font-medium text-text-main">
                {allRevoked
                  ? "Todos los guardianes están revocados."
                  : "Ningún guardián está enviando señal en este momento."}
              </p>
              <p className="text-text-muted">
                {allRevoked
                  ? "Los monitores internos asociados permanecen pausados hasta que registres un nuevo guardián."
                  : `${inactiveBreakdown}${
                      summary.impactedMonitors > 0
                        ? ` · ${summary.impactedMonitors} ${
                            summary.impactedMonitors === 1
                              ? "monitor interno afectado"
                              : "monitores internos afectados"
                          }`
                        : ""
                    }.`}
              </p>
            </div>
          </div>
          {allRevoked && admin && !atQuotaLimit && (
            <button
              type="button"
              onClick={() => setPanel("create")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent-green/15 hover:bg-accent-green text-accent-green hover:text-black border border-accent-green/35 transition-colors cursor-pointer shrink-0 !min-h-0"
            >
              <Plus size={13} />
              <span>Registrar nuevo guardián</span>
            </button>
          )}
        </div>
      )}

      {/* 4. Main Directory: Table vs Status-Wall Cards vs Guided Empty State */}
      <section aria-label="Directorio de Guardianes Senti9" className="min-w-0">
        {directory.isLoading && !directory.data ? (
          <div className="w-full max-w-[1400px] mx-auto flex flex-col items-center justify-center py-20 rounded-2xl border border-border-base bg-bg-card text-text-muted gap-3">
            <Loader2 size={26} className="animate-spin text-accent-green" />
            <p className="text-xs font-mono">
              Consultando guardianes Senti9...
            </p>
          </div>
        ) : sortedProbes.length > 0 ? (
          viewMode === "table" ? (
            <Senti9TableView
              sortedProbes={sortedProbes}
              groupedProbes={groupedProbes}
              collapsedGroups={collapsedGroups}
              onToggleGroup={toggleGroup}
              density={density}
              hasFilters={hasFilters}
              sortField={sortField}
              sortAsc={sortAsc}
              onSortChange={handleSortChange}
              admin={admin}
              canCreateMonitor={canCreateMonitor}
              onSelectProbe={(probe, section = "operation") =>
                setSelected({ id: probe.id, section })
              }
              onCreateMonitor={(id) =>
                navigate(`/monitoring?create=1&agent=${id}`)
              }
              onToggleProbe={handleToggleProbe}
            />
          ) : (
            <Senti9CardGridView
              sortedProbes={sortedProbes}
              groupedProbes={groupedProbes}
              collapsedGroups={collapsedGroups}
              onToggleGroup={toggleGroup}
              density={density}
              hasFilters={hasFilters}
              admin={admin}
              canCreateMonitor={canCreateMonitor}
              onSelectProbe={(probe, section = "operation") =>
                setSelected({ id: probe.id, section })
              }
              onCreateMonitor={(id) =>
                navigate(`/monitoring?create=1&agent=${id}`)
              }
              onToggleProbe={handleToggleProbe}
            />
          )
        ) : hasFilters ? (
          <div className="w-full max-w-[1400px] mx-auto flex flex-col items-center justify-center py-16 px-6 rounded-2xl border border-border-base bg-bg-card text-center space-y-3">
            <div className="p-3 rounded-2xl bg-bg-dark border border-border-base text-text-muted">
              <Server size={28} />
            </div>
            <h3 className="text-base font-semibold text-text-main">
              No se encontraron guardianes con estos filtros
            </h3>
            <p className="text-xs text-text-muted max-w-md">
              Ajusta la búsqueda, estado, plataforma o versión para ver el resto
              del directorio.
            </p>
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-bg-dark border border-border-base hover:border-accent-green text-text-main transition-colors cursor-pointer"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          /* Compact Guided Empty State (~150px) — single primary CTA stays in page header */
          <div className="w-full max-w-[1400px] mx-auto rounded-2xl border border-border-base bg-bg-card px-5 py-5 sm:px-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base sm:text-[17px] font-semibold text-text-main tracking-tight">
                Conecta tu primer guardián
              </h2>
              <p className="text-xs text-text-muted">
                Un contenedor ligero dentro de tu red que monitorea servicios
                privados sin abrir puertos.
              </p>
            </div>

            <ol className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-0 md:divide-x md:divide-border-base/60 pt-1 text-xs">
              <li className="md:pr-5 space-y-0.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-semibold text-accent-green">
                    1
                  </span>
                  <span className="font-medium text-text-main">Requisitos</span>
                </div>
                <p className="text-text-muted pl-4">
                  Docker (Linux, Compose o Windows) + salida HTTPS 443.
                </p>
              </li>
              <li className="md:px-5 space-y-0.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-semibold text-accent-green">
                    2
                  </span>
                  <span className="font-medium text-text-main">
                    Ejecuta el comando
                  </span>
                </div>
                <p className="text-text-muted pl-4">
                  Descarga tu token único y pega el comando en tu servidor.
                </p>
              </li>
              <li className="md:pl-5 space-y-0.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-semibold text-accent-green">
                    3
                  </span>
                  <span className="font-medium text-text-main">
                    Espera la señal
                  </span>
                </div>
                <p className="text-text-muted pl-4">
                  Aparece conectado en unos segundos para{" "}
                  <Link
                    to="/monitoring?create=1&runner=agent"
                    className="text-accent-green hover:underline font-medium"
                  >
                    monitores en Uptime
                  </Link>
                  .
                </p>
              </li>
            </ol>

            <div className="flex items-center justify-end pt-1 border-t border-border-base/50">
              <button
                type="button"
                onClick={() => setPanel("guide")}
                className="inline-flex items-center gap-1 text-xs font-medium text-text-muted hover:text-accent-green transition-colors cursor-pointer !min-h-0"
              >
                <span>Ver requisitos completos</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        )}

        <div className="pt-4 w-full max-w-[1400px] mx-auto">
          <DirectoryPagination directory={directory} />
        </div>
      </section>

      {/* 5. Modals & Slide-Over Detail Drawer */}
      {panel === "guide" && (
        <Senti9InstallGuide
          onClose={() => setPanel(null)}
          onRegister={
            admin ? () => setPanel(atQuotaLimit ? "upgrade" : "create") : undefined
          }
        />
      )}

      {panel === "create" && (
        <CreateProbeModal isOpen onClose={() => setPanel(null)} />
      )}

      {panel === "upgrade" && (
        <UpgradePlanModal
          isOpen
          onClose={() => setPanel(null)}
          currentTier={refresh.subscription?.plan_tier || "free"}
          subscriptionSummary={refresh.subscription}
          initialReason={
            quota
              ? `Alcanzaste el límite de tu plan (${quota.current} de ${quota.limit} ${
                  quota.limit === 1 ? "guardián" : "guardianes"
                }). Mejora tu plan para registrar más guardianes Senti9.`
              : "Mejora tu plan para ampliar el límite de guardianes Senti9."
          }
        />
      )}

      {pauseConfirm &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 animate-in fade-in duration-150"
            onClick={() => !toggleMutation.isPending && setPauseConfirm(null)}
          >
            <ModalSurface
              label={`Confirmar pausa de ${pauseConfirm.name}`}
              onClose={() => !toggleMutation.isPending && setPauseConfirm(null)}
              className="w-full max-w-md rounded-2xl border border-border-base bg-bg-card p-5 shadow-2xl space-y-4"
            >
              {(() => {
                const impactCount =
                  pauseConfirm.active_targets_count ??
                  pauseConfirm.assigned_targets_count ??
                  0;
                return (
                  <>
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 shrink-0">
                        <AlertTriangle size={18} />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-sm font-bold text-text-main leading-snug">
                          {impactCount > 0
                            ? `Pausar ${pauseConfirm.name} detendrá ${impactCount} ${
                                impactCount === 1 ? "monitor" : "monitores"
                              }. ¿Continuar?`
                            : `¿Pausar el guardián ${pauseConfirm.name}?`}
                        </h3>
                        <p className="text-xs text-text-muted leading-relaxed">
                          {impactCount > 0
                            ? "Los monitores LAN asociados aparecerán en Uptime como «Pausado: guardián detenido» y no se marcarán como caídos. El token del guardián se conserva."
                            : "El guardián dejará de despachar tareas LAN hasta que lo reactives. Su token de conexión se conserva."}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={toggleMutation.isPending}
                        onClick={() => setPauseConfirm(null)}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-text-muted hover:text-text-main bg-bg-dark border border-border-base cursor-pointer disabled:opacity-50 !min-h-0"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={toggleMutation.isPending}
                        onClick={confirmPauseProbe}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black transition-colors cursor-pointer disabled:opacity-50 !min-h-0"
                      >
                        {toggleMutation.isPending && (
                          <Loader2 size={12} className="animate-spin" />
                        )}
                        <span>Pausar guardián</span>
                      </button>
                    </div>
                  </>
                );
              })()}
            </ModalSurface>
          </div>,
          document.body,
        )}

      {selected && (
        <Senti9DetailDrawer
          key={`${selected.id}-${selected.section}`}
          probeId={selected.id}
          probes={sortedProbes}
          initialSection={selected.section}
          admin={admin}
          canCreateMonitor={canCreateMonitor}
          onSelectProbeId={(nextId) =>
            setSelected({ id: nextId, section: "operation" })
          }
          onCreateMonitor={(id) =>
            navigate(`/monitoring?create=1&agent=${id}`)
          }
          onToggleProbe={handleToggleProbe}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
