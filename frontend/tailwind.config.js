/** @type {import('tailwindcss').Config} */
const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Canonical multi-theme tokens (themes.css)
        bg: c('bg'),
        surface: c('surface'),
        'surface-2': c('surface-2'),
        border: c('border'),
        'border-input': c('border-input'),
        'border-subtle': c('border'),
        fg: c('fg'),
        muted: c('muted'),
        accent: c('accent'),
        'accent-fg': c('accent-fg'),
        ok: c('ok'),
        warn: c('warn'),
        down: c('down'),
        nodata: c('nodata'),

        // Legacy semantic aliases bridged to the active theme
        'bg-dark': 'rgb(var(--sentinel-bg-dark, 10 14 20) / <alpha-value>)',
        'bg-main': 'rgb(var(--bg, 10 14 20) / <alpha-value>)',
        'bg-card': 'rgb(var(--sentinel-bg-card, 17 24 33) / <alpha-value>)',
        'bg-card-hover': 'rgb(var(--sentinel-bg-card-hover, 23 32 43) / <alpha-value>)',
        'border-base': 'rgb(var(--sentinel-border-base, 36 48 64) / <alpha-value>)',
        'border-accent': 'rgb(var(--sentinel-border-accent, 88 106 128) / <alpha-value>)',

        'text-main': 'rgb(var(--fg, 230 237 243) / <alpha-value>)',
        'text-muted': 'rgb(var(--sentinel-text-muted, 147 161 176) / <alpha-value>)',
        'text-dim': 'rgb(var(--sentinel-text-dim, 147 161 176) / <alpha-value>)',

        'accent-green': 'rgb(var(--sentinel-accent-green, 45 212 191) / <alpha-value>)',
        'accent-green-glow': 'rgb(var(--sentinel-accent-green-glow, 45 212 191) / <alpha-value>)',
        'accent-cyan': 'rgb(var(--sentinel-accent-cyan, 56 217 245) / <alpha-value>)',
        'accent-cyan-glow': 'rgb(var(--sentinel-accent-cyan-glow, 34 211 238) / <alpha-value>)',
        'accent-purple': 'rgb(var(--sentinel-accent-purple, 180 153 255) / <alpha-value>)',
        'accent-blue': 'rgb(var(--sentinel-accent-blue, 96 165 250) / <alpha-value>)',
        'accent-red': 'rgb(var(--sentinel-accent-red, 248 113 113) / <alpha-value>)',
        'accent-yellow': 'rgb(var(--sentinel-accent-yellow, 251 191 36) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Roboto', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
