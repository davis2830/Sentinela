import {
  useThemeStore,
  type ThemePreference,
  type ResolvedTheme,
} from "../store/themeStore";

export type { ThemePreference, ResolvedTheme };

export interface ThemeOptionMeta {
  value: ThemePreference;
  label: string;
  description: string;
  swatchBg: string;
  swatchAccent: string;
}

export const THEME_OPTIONS: readonly ThemeOptionMeta[] = [
  {
    value: "system",
    label: "Sistema",
    description: "Sigue la apariencia del sistema operativo",
    swatchBg: "linear-gradient(135deg, rgb(10 14 20) 50%, rgb(245 247 250) 50%)",
    swatchAccent: "rgb(45 212 191)",
  },
  {
    value: "dark",
    label: "Oscuro",
    description: "Contraste NOC en grafito profundo",
    swatchBg: "rgb(10 14 20)",
    swatchAccent: "rgb(45 212 191)",
  },
  {
    value: "light",
    label: "Claro",
    description: "Superficie diurna de alta legibilidad",
    swatchBg: "rgb(245 247 250)",
    swatchAccent: "rgb(15 118 110)",
  },
  {
    value: "midnight",
    label: "Medianoche",
    description: "Índigo nocturno con acento lavanda",
    swatchBg: "rgb(11 14 26)",
    swatchAccent: "rgb(139 156 255)",
  },
];

export function useTheme() {
  const preference = useThemeStore((s) => s.preference);
  const resolved = useThemeStore((s) => s.resolved);
  const isSaving = useThemeStore((s) => s.isSaving);
  const setPreference = useThemeStore((s) => s.setPreference);

  return {
    preference,
    resolved,
    isSaving,
    setPreference,
    options: THEME_OPTIONS,
  };
}
