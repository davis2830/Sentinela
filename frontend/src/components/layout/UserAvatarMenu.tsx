import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  ChevronDown,
  LogOut,
  Monitor,
  Moon,
  Sparkles,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { useTheme, type ThemePreference } from "../../hooks/useTheme";

const THEME_ICONS: Record<ThemePreference, typeof Monitor> = {
  system: Monitor,
  dark: Moon,
  light: Sun,
  midnight: Sparkles,
};

interface UserAvatarMenuProps {
  initials: string;
  email: string;
  fullName?: string;
  onLogout: () => void | Promise<void>;
}

export default function UserAvatarMenu({
  initials,
  email,
  fullName,
  onLogout,
}: UserAvatarMenuProps) {
  const { preference, setPreference, options } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLElement>(
            'button[role^="menuitem"], a[role^="menuitem"]',
          ) ?? [],
        );
        if (!items.length) return;
        event.preventDefault();
        const activeIdx = items.findIndex((el) => el === document.activeElement);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          activeIdx < 0
            ? event.key === "ArrowDown"
              ? 0
              : items.length - 1
            : (activeIdx + delta + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menú de usuario y apariencia"
        data-testid="user-avatar-menu-trigger"
        className="inline-flex items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-xs text-muted hover:border-border hover:bg-surface hover:text-fg transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg !min-h-0"
        title={email}
      >
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border-input bg-surface-2 text-[11px] font-semibold text-fg shrink-0">
          {initials}
        </span>
        <span className="hidden md:inline max-w-44 truncate">{email}</span>
        <ChevronDown
          size={13}
          className={`hidden sm:inline shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Cuenta y tema"
          data-testid="user-avatar-menu"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-border bg-surface p-1.5 shadow-xl"
        >
          <div className="px-2.5 py-2 border-b border-border/80">
            {fullName ? (
              <p className="text-xs font-semibold text-fg truncate">{fullName}</p>
            ) : null}
            <p className="text-[11px] text-muted truncate">{email}</p>
          </div>

          <div className="py-1.5 border-b border-border/80" role="group" aria-label="Apariencia">
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Apariencia
            </p>
            <div className="space-y-0.5">
              {options.map((opt) => {
                const Icon = THEME_ICONS[opt.value];
                const selected = preference === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    data-testid={`theme-option-${opt.value}`}
                    onClick={() => {
                      void setPreference(opt.value);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer !min-h-0 ${
                      selected
                        ? "bg-accent/15 text-accent font-semibold"
                        : "text-fg hover:bg-surface-2"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-end justify-end overflow-hidden rounded-full border border-border-input p-0.5"
                        style={{ background: opt.swatchBg }}
                        aria-hidden="true"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ background: opt.swatchAccent }}
                        />
                      </span>
                      <Icon size={13} className="shrink-0 opacity-85" aria-hidden="true" />
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {selected ? (
                      <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-1.5 space-y-0.5">
            <Link
              to="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-fg hover:bg-surface-2 transition-colors"
            >
              <UserIcon size={14} className="shrink-0 text-muted" aria-hidden="true" />
              <span>Mi perfil</span>
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void onLogout();
              }}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-down hover:bg-down/15 transition-colors cursor-pointer !min-h-0"
            >
              <LogOut size={14} className="shrink-0" aria-hidden="true" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
