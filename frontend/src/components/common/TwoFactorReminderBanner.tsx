import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldAlert, ArrowRight, X, Lock } from "lucide-react";
import { useAuthStore } from "../../store/authStore";

const DISMISS_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function isDismissedInStorage(key: string): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

interface TwoFactorReminderBannerProps {
  suppress?: boolean;
}

export default function TwoFactorReminderBanner({
  suppress = false,
}: TwoFactorReminderBannerProps) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const storageKey = `sentinela_2fa_dismissed_until_${user?.id ?? "anon"}`;
  const [isDismissed, setIsDismissed] = useState<boolean>(() =>
    isDismissedInStorage(storageKey),
  );

  const handleDismiss = () => {
    setIsDismissed(true);
    try {
      localStorage.setItem(storageKey, String(Date.now() + DISMISS_DURATION_MS));
    } catch {
      // Ignore storage quota errors
    }
  };

  const shouldShow =
    !suppress &&
    !isDismissed &&
    user &&
    !user.is_2fa_enabled &&
    (user.requires_2fa_setup || user.is_staff || user.is_superuser);

  if (!shouldShow) {
    return null;
  }

  return (
    <div className="relative overflow-hidden bg-accent-purple/5 border border-accent-purple/25 rounded-lg px-3 py-2">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded-lg bg-accent-purple/10 text-accent-purple shrink-0">
            <ShieldAlert size={16} />
          </div>

          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-text-main font-sans">
                Protege tu cuenta con 2FA
              </span>
            </div>
            <p className="text-xs text-text-muted font-sans leading-relaxed">
              Vincula un autenticador para reforzar la seguridad de tu acceso.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0 justify-end">
          <button
            type="button"
            onClick={() => navigate("/profile", { state: { tab: "security" } })}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border border-accent-purple/30 text-accent-purple hover:bg-accent-purple/10 transition-colors cursor-pointer"
          >
            <Lock size={14} />
            <span>Configurar 2FA</span>
            <ArrowRight size={14} />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            title="Ocultar durante 30 días"
            aria-label="Ocultar aviso de 2FA durante 30 días"
            className="p-2 rounded-xl text-text-dim hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
