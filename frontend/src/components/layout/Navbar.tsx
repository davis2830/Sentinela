import { Link, useNavigate } from "react-router-dom";
import { LogOut, Activity, Pause } from "lucide-react";
import { useAuthStore } from "../../store/authStore";
import { useConnectivityRefresh } from "../../hooks/useConnectivityRefresh";
import { formatRefreshCountdown } from "../../hooks/useAutoRefresh";
import BetaFeedbackLink from "../common/BetaFeedbackLink";
import NavbarFrame from "./NavbarFrame";

function formatElapsedShort(seconds: number): string {
  if (seconds < 5) return "recién";
  if (seconds < 60) return `hace ${seconds} s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `hace ${mins} min`;
  return `hace ${Math.floor(mins / 60)} h`;
}

export default function Navbar() {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const refresh = useConnectivityRefresh();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const liveDisabled = !refresh.ready || Boolean(refresh.blockedReason);

  return (
    <>
      <NavbarFrame
        badge="Observabilidad"
        home="/dashboard"
        actions={
          <div className="flex items-center gap-3 sm:gap-4">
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

            <BetaFeedbackLink />
            <Link
              to="/profile"
              className="hidden md:flex items-center gap-2 text-xs text-text-muted hover:text-accent-green transition-colors"
              title="Ver perfil de usuario"
            >
              <Activity className="text-accent-green" size={16} />
              <span className="max-w-52 truncate">
                {user?.email || "admin@sentinel.local"}
              </span>
            </Link>
            <button
              aria-label="Cerrar sesión"
              onClick={handleLogout}
              className="flex items-center gap-2 text-text-muted hover:text-accent-red transition-colors text-sm"
            >
              <LogOut size={18} />
              <span className="hidden sm:inline">Cerrar Sesion</span>
            </button>
          </div>
        }
      />

      {/* Omnibar Modal */}
    </>
  );
}
