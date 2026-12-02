import { create } from "zustand";
import { api } from "../services/api";

export type ThemePreference = "system" | "dark" | "light" | "midnight";
export type ResolvedTheme = "dark" | "light" | "midnight";

export const THEME_STORAGE_KEY = "sentinel-theme";

const VALID_PREFERENCES: ReadonlySet<string> = new Set([
  "system",
  "dark",
  "light",
  "midnight",
]);

const THEME_BG_HEX: Record<ResolvedTheme, string> = {
  dark: "#0A0E14",
  light: "#F5F7FA",
  midnight: "#0B0E1A",
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && VALID_PREFERENCES.has(value);
}

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: light)").matches
    ) {
      return "light";
    }
    return "dark";
  }
  return preference;
}

function updateThemeMeta(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  const computedBg = getComputedStyle(document.documentElement)
    .getPropertyValue("--bg")
    .trim();
  const color = computedBg ? `rgb(${computedBg})` : THEME_BG_HEX[resolved];
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", color);
  document.documentElement.style.backgroundColor = THEME_BG_HEX[resolved];
}

function applyThemeToDom(resolved: ResolvedTheme, suppressTransitions: boolean) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (suppressTransitions) {
    root.classList.add("no-transitions");
  }
  root.dataset.theme = resolved;
  updateThemeMeta(resolved);
  if (suppressTransitions) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove("no-transitions");
      });
    });
  }
  window.dispatchEvent(
    new CustomEvent("sentinel:theme-changed", { detail: { theme: resolved } }),
  );
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  isSaving: boolean;
  setPreference: (
    next: ThemePreference,
    options?: { persistRemote?: boolean; suppressTransitions?: boolean },
  ) => Promise<void>;
  syncFromUser: (remotePreference?: string | null) => void;
  refreshSystemTheme: () => void;
}

const initialPreference = readStoredPreference();
const initialResolved = resolveTheme(initialPreference);

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: initialPreference,
  resolved: initialResolved,
  isSaving: false,

  setPreference: async (next, options = {}) => {
    const { persistRemote = true, suppressTransitions = true } = options;
    if (!isThemePreference(next)) return;
    const resolved = resolveTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* Storage unavailable (private mode); DOM state still applies. */
    }
    applyThemeToDom(resolved, suppressTransitions);
    set({ preference: next, resolved });

    if (!persistRemote) return;
    const hasToken =
      typeof window !== "undefined" && Boolean(window.localStorage.getItem("access_token"));
    if (!hasToken) return;

    set({ isSaving: true });
    try {
      await api.patch("auth/me/", { theme_preference: next });
      window.dispatchEvent(
        new CustomEvent("sentinel:user-theme-saved", {
          detail: { theme_preference: next },
        }),
      );
    } catch {
      /* Local preference remains active; backend will reconcile on next profile update. */
    } finally {
      set({ isSaving: false });
    }
  },

  syncFromUser: (remotePreference) => {
    if (!isThemePreference(remotePreference)) return;
    const current = get().preference;
    const resolved = resolveTheme(remotePreference);
    if (current !== remotePreference || get().resolved !== resolved) {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, remotePreference);
      } catch {
        /* Ignore storage errors. */
      }
      applyThemeToDom(resolved, true);
      set({ preference: remotePreference, resolved });
    }
  },

  refreshSystemTheme: () => {
    const { preference, resolved } = get();
    if (preference !== "system") return;
    const nextResolved = resolveTheme("system");
    if (nextResolved !== resolved) {
      applyThemeToDom(nextResolved, true);
      set({ resolved: nextResolved });
    }
  },
}));

let initialized = false;

export function initThemeLifecycle() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const { resolved } = useThemeStore.getState();
  applyThemeToDom(resolved, false);

  if (typeof window.matchMedia === "function") {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => useThemeStore.getState().refreshSystemTheme();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
    }
  }

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY && isThemePreference(event.newValue)) {
      const next = event.newValue;
      const nextResolved = resolveTheme(next);
      applyThemeToDom(nextResolved, true);
      useThemeStore.setState({ preference: next, resolved: nextResolved });
    }
  });
}
