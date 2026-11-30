import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bell, LogOut, Pause, Search } from "lucide-react";
import { api } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { useConnectivityRefresh } from "../../hooks/useConnectivityRefresh";
import { formatRefreshCountdown } from "../../hooks/useAutoRefresh";
import BetaFeedbackLink from "../common/BetaFeedbackLink";
import OmnibarSearch from "../common/OmnibarSearch";
import NavbarFrame from "./NavbarFrame";

function formatElapsedShort(seconds: number): string {
  if (seconds < 60) return `hace ${Math.max(1, seconds)} s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `hace ${mins} min`;
  return `hace ${Math.floor(mins / 60)} h`;
}

function getUserInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || "US").trim();
  const parts = source.split(/[\s.@_+-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function Navbar() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const refresh = useConnectivityRefresh();
  const [omnibarOpen, setOmnibarOpen] = useState(false);

  const organizationId =
    typeof user?.organization === "string"
      ? user.organization
      : (user?.organization as { id?: string } | null | undefined)?.id ?? null;

  const { data: navSummary } = useQuery<{
    items?: Record<string, { count?: number; severity?: string }>;
  }>({
    queryKey: ["org-nav-summary", organizationId],
    queryFn: async () =>
      (await api.get("organizations/current/nav-summary/")).data?.data,
    enabled: Boolean(organizationId),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOmnibarOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const liveDisabled = !refresh.ready || Boolean(refresh.blockedReason);
  const alertsBadge = navSummary?.items?.["/alerts"];
  const alertCount = Number(alertsBadge?.count ?? 0);
  const initials = getUserInitials(
    `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
    user?.email,
  );

  return (
    <>
      <NavbarFrame
        badge="Observabilidad"
        home="/dashboard"
        center={
          <button
            type="button"
            onClick={() => setOmnibarOpen(true)}
            aria-label="Abrir búsqueda rápida (Ctrl+K)"
            className="hidden md:flex items-center justify-between gap-4 w-72 lg:w-96 rounded-md border border-border-base bg-bg-card/80 px-3 py-1.5 text-xs text-text-muted hover:border-border-subtle hover:text-text-main transition-colors cursor-pointer !min-h-0"
          >
            <span className="flex items-center gap-2 truncate">
              <Search size={13} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Buscar sitios, incidentes o secciones…</span>
            </span>
            <kbd className="rounded border border-border-base bg-bg-dark px-1.5 py-0.5 text-[10px] font-mono text-text-muted shrink-0">
              Ctrl+K
            </kbd>
          </button>
        }
        actions={
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <button
              type="button"
              onClick={() => setOmnibarOpen(true)}
              aria-label="Buscar"
              className="md:hidden inline-flex items-center justify-center rounded-md border border-border-base bg-bg-card p-1.5 text-text-muted hover:text-text-main !min-h-0"
            >
              <Search size={15} />
            </button>

            <button
              type="button"
              onClick={refresh.toggle}
              disabled={liveDisabled}
              data-testid="automatic-refresh-control"
              aria-label={
                refresh.enabled
                  ? "Pausar auto-refresco"
                  : "Activar auto-refresco"
              }
              aria-pressed={refresh.enabled}
              title={
                refresh.blockedReason
                  ? refresh.blockedReason
                  : refresh.enabled
                    ? `Consulta automática de datos guardados activa. Próxima actualización en ${formatRefreshCountdown(refresh.countdown)}. Haz clic para pausar.`
                    : "Consulta automática pausada. Haz clic para reanudar."
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 !min-h-0 ${
                refresh.enabled && !liveDisabled
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15"
                  : "border-border-base bg-bg-card text-text-muted hover:text-text-main"
              }`}
            >
              {refresh.enabled && !liveDisabled ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Pause size={11} className="shrink-0" aria-hidden="true" />
              )}
              <span className="tabular-nums whitespace-nowrap">
                {refresh.blockedReason
                  ? refresh.blockedReason
                  : !refresh.ready
                    ? "Auto no disponible"
                    : refresh.enabled
                      ? `En vivo · ${formatElapsedShort(refresh.lastUpdatedSecondsAgo)}`
                      : "Auto pausado"}
              </span>
            </button>

            <Link
              to="/alerts"
              aria-label={
                alertCount > 0
                  ? `${alertCount} alertas activas`
                  : "Ver alertas"
              }
              title={alertCount > 0 ? `${alertCount} alertas activas` : "Alertas"}
              className="relative inline-flex items-center justify-center rounded-md p-1.5 text-text-muted hover:text-text-main hover:bg-bg-card transition-colors"
            >
              <Bell size={16} />
              {alertCount > 0 && (
                <span
                  className={`absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full text-[10px] font-semibold flex items-center justify-center tabular-nums ${
                    alertsBadge?.severity === "danger"
                      ? "bg-red-500 text-white"
                      : "bg-amber-400 text-slate-950"
                  }`}
                >
                  {alertCount > 99 ? "99+" : alertCount}
                </span>
              )}
            </Link>

            <BetaFeedbackLink />

            <Link
              to="/profile"
              className="hidden md:flex items-center gap-2 text-xs text-text-muted hover:text-text-main transition-colors"
              title={user?.email || "Ver perfil de usuario"}
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border-base bg-bg-card text-[10px] font-semibold text-text-main shrink-0">
                {initials}
              </span>
              <span className="max-w-44 truncate">
                {user?.email || "admin@sentinel.local"}
              </span>
            </Link>

            <button
              aria-label="Cerrar sesión"
              onClick={handleLogout}
              className="flex items-center gap-1.5 text-text-muted hover:text-accent-red transition-colors text-sm cursor-pointer"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </div>
        }
      />

      <OmnibarSearch isOpen={omnibarOpen} onClose={() => setOmnibarOpen(false)} />
    </>
  );
}
