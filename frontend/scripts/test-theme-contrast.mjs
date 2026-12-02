import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THEMES_CSS_PATH = path.resolve(__dirname, "../src/styles/themes.css");

function parseThemesCss(cssText) {
  const themes = {};
  const blockRegex = /\[data-theme="(dark|light|midnight)"\]\s*\{([^}]+)\}/g;
  let match;
  while ((match = blockRegex.exec(cssText)) !== null) {
    const [, themeName, body] = match;
    const vars = {};
    const varRegex = /--([a-z0-9-]+)\s*:\s*(\d+)\s+(\d+)\s+(\d+)\s*;/g;
    let vm;
    while ((vm = varRegex.exec(body)) !== null) {
      vars[vm[1]] = [Number(vm[2]), Number(vm[3]), Number(vm[4])];
    }
    themes[themeName] = vars;
  }
  return themes;
}

function relativeLuminance([r, g, b]) {
  const toLinear = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function alphaBlend(fg, bg, alpha) {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

const css = fs.readFileSync(THEMES_CSS_PATH, "utf-8");
const themes = parseThemesCss(css);

test("themes.css defines dark, light, and midnight blocks with required RGB channels", () => {
  const required = [
    "bg",
    "surface",
    "surface-2",
    "border",
    "border-input",
    "fg",
    "muted",
    "accent",
    "accent-fg",
    "ok",
    "warn",
    "down",
    "nodata",
  ];
  for (const name of ["dark", "light", "midnight"]) {
    assert.ok(themes[name], `Missing [data-theme="${name}"] block`);
    for (const token of required) {
      assert.ok(
        Array.isArray(themes[name][token]),
        `Missing RGB channel token --${token} in ${name}`,
      );
    }
  }
});

for (const themeName of ["dark", "light", "midnight"]) {
  test(`WCAG 2.1 contrast minimums pass for theme "${themeName}"`, () => {
    const t = themes[themeName];
    const checks = [
      ["fg on bg", t.fg, t.bg, 4.5],
      ["fg on surface", t.fg, t.surface, 4.5],
      ["fg on surface-2", t.fg, t["surface-2"], 4.5],
      ["muted on bg", t.muted, t.bg, 4.5],
      ["muted on surface", t.muted, t.surface, 4.5],
      ["muted on surface-2", t.muted, t["surface-2"], 4.5],
      ["ok on surface", t.ok, t.surface, 4.5],
      ["warn on surface", t.warn, t.surface, 4.5],
      ["down on surface", t.down, t.surface, 4.5],
      ["nodata on surface", t.nodata, t.surface, 4.5],
      ["ok on ok/15 pill", t.ok, alphaBlend(t.ok, t.surface, 0.15), 4.5],
      ["warn on warn/15 pill", t.warn, alphaBlend(t.warn, t.surface, 0.15), 4.5],
      ["down on down/15 pill", t.down, alphaBlend(t.down, t.surface, 0.15), 4.5],
      ["accent-fg on accent", t["accent-fg"], t.accent, 4.5],
      ["accent-fg on down button", t["accent-fg"], t.down, 4.5],
      ["border-input on surface", t["border-input"], t.surface, 3.0],
    ];

    for (const [label, fg, bg, minRatio] of checks) {
      const actual = contrastRatio(fg, bg);
      assert.ok(
        actual >= minRatio,
        `[${themeName}] ${label} contrast ${actual.toFixed(2)}:1 is below ${minRatio}:1`,
      );
    }
  });
}
