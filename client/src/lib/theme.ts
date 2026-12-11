/**
 * The colour theme (Settings > Theme). The design's brand colours are CSS
 * variables derived from their originals (styles/theme-colors.css): this
 * module only sets two numbers on the document, a hue turn (--th-h, OKLCH
 * degrees) and a colourfulness scale (--th-c). Lightness never changes, so
 * text contrast holds in every theme. Status colours keep their meaning.
 */
export const THEME_KEY = "shield.pref.theme";

/** The design's accent, #c4142f, in OKLCH. */
export const BASE = { l: 0.5244, c: 0.2024, h: 22.06 } as const;

export type Theme = {
  /** Accent hue, OKLCH degrees 0-360. */
  hue: number;
  /** Colourfulness relative to the design, 0.15-1.4. */
  intensity: number;
};

export const DEFAULT_THEME: Theme = { hue: BASE.h, intensity: 1 };

export const PRESETS: { name: string; theme: Theme }[] = [
  { name: "Rose", theme: DEFAULT_THEME },
  { name: "Coral", theme: { hue: 40, intensity: 1 } },
  { name: "Amber", theme: { hue: 70, intensity: 0.85 } },
  { name: "Emerald", theme: { hue: 155, intensity: 0.8 } },
  { name: "Ocean", theme: { hue: 235, intensity: 0.9 } },
  { name: "Indigo", theme: { hue: 275, intensity: 0.95 } },
  { name: "Orchid", theme: { hue: 320, intensity: 1 } },
  { name: "Graphite", theme: { hue: BASE.h, intensity: 0.15 } },
];

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const norm = (h: number) => ((h % 360) + 360) % 360;

export function sameTheme(a: Theme, b: Theme) {
  return (
    Math.abs(norm(a.hue) - norm(b.hue)) < 0.5 &&
    Math.abs(a.intensity - b.intensity) < 0.01
  );
}

export function loadTheme(): Theme {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (!raw) return DEFAULT_THEME;
    const v = JSON.parse(raw) as Partial<Theme>;
    if (typeof v.hue !== "number" || typeof v.intensity !== "number")
      return DEFAULT_THEME;
    return { hue: norm(v.hue), intensity: clamp(v.intensity, 0.15, 1.4) };
  } catch {
    return DEFAULT_THEME;
  }
}

/** Sets the theme on the document; every brand colour follows at once. */
export function applyTheme(t: Theme = loadTheme()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const shift = norm(t.hue - BASE.h);
  root.style.setProperty("--th-h", String(Math.round(shift * 100) / 100));
  root.style.setProperty("--th-c", String(Math.round(t.intensity * 100) / 100));
  root.style.setProperty("--th-k", String(spreadFor(t)));
  if (sameTheme(t, DEFAULT_THEME)) delete root.dataset.theme;
  else root.dataset.theme = "custom";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", accentHex(t));
}

export function saveTheme(t: Theme) {
  try {
    if (sameTheme(t, DEFAULT_THEME)) window.localStorage.removeItem(THEME_KEY);
    else
      window.localStorage.setItem(
        THEME_KEY,
        JSON.stringify({
          hue: Math.round(norm(t.hue) * 10) / 10,
          intensity: Math.round(t.intensity * 100) / 100,
        }),
      );
  } catch {
    // Preferences are optional.
  }
  applyTheme(t);
  window.dispatchEvent(new Event("shield-theme"));
}

/* ---------------------------------------------------- OKLCH <-> sRGB hex */

const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const fromLinear = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

/** A #rrggbb colour as OKLCH. */
export function hexToOklch(hex: string): { l: number; c: number; h: number } {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    toLinear(v / 255),
  ) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: L,
    c: Math.hypot(A, B),
    h: norm((Math.atan2(B, A) * 180) / Math.PI),
  };
}

/** An OKLCH colour as #rrggbb, its chroma reduced until it fits sRGB. */
export function oklchToHex(l: number, c: number, h: number): string {
  for (let cc = c; cc >= 0; cc -= 0.004) {
    const a = cc * Math.cos((h * Math.PI) / 180);
    const b = cc * Math.sin((h * Math.PI) / 180);
    const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
      -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
      -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
    ].map(fromLinear);
    if (rgb.every((v) => v >= -0.001 && v <= 1.001))
      return `#${rgb
        .map((v) =>
          Math.round(clamp(v, 0, 1) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
  }
  return "#808080";
}

/** The accent colour a theme gives, as #rrggbb. */
export function accentHex(t: Theme) {
  return oklchToHex(BASE.l, BASE.c * t.intensity, t.hue);
}

/** The theme whose accent is closest to a picked colour. */
export function themeFromHex(hex: string): Theme {
  const { c, h } = hexToOklch(hex);
  return {
    hue: c < 0.01 ? BASE.h : h,
    intensity: clamp(c / BASE.c, 0.15, 1.4),
  };
}

/* ------------------------------------------------- contrast in any hue */

/** The colour CSS derives from a design colour (styles/theme-colors.css). */
export function themed(hex: string, t: Theme, k: number): string {
  const { l, c, h } = hexToOklch(hex);
  const shift = norm(t.hue - BASE.h);
  return oklchToHex(clamp(l + (l - 0.7) * k, 0, 1), c * t.intensity, h + shift);
}

function luminance(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    toLinear(v / 255),
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [
    number,
    number,
  ];
  return (x + 0.05) / (y + 0.05);
}

/** Text colours of the design against the surfaces they sit on. */
const TEXT = ["#c4142f", "#a3112e", "#b3123a", "#5c0a1c", "#5a464e", "#3a2a31"];
const SURFACE = ["#fde8ec", "#f9dfe7", "#f0e2e8", "#fbe0e5", "#f3dbe3"];
/** White text sits on these accent fills (buttons, badges). */
const FILL = ["#c4142f", "#a3112e", "#b3123a", "#9c0a2c"];

function pairs(t: Theme, k: number) {
  const out: { got: number; base: number }[] = [];
  for (const fg of TEXT)
    for (const bg of [...SURFACE, "#ffffff"])
      out.push({
        got: contrast(
          themed(fg, t, k),
          bg === "#ffffff" ? bg : themed(bg, t, k),
        ),
        base: contrast(fg, bg),
      });
  for (const bg of FILL)
    out.push({
      got: contrast("#ffffff", themed(bg, t, k)),
      base: contrast("#ffffff", bg),
    });
  return out;
}

/**
 * The smallest lightness spread at which every text pair keeps at least the
 * contrast it has in the design, up to WCAG AA (4.5:1) plus a margin. Some
 * hues (blues, ambers) need a little more darkness for the same contrast.
 */
export function spreadFor(t: Theme): number {
  if (sameTheme(t, DEFAULT_THEME)) return 0;
  for (let k = 0; k <= 0.6; k += 0.02) {
    const ok = pairs(t, k).every(
      (p) => p.got >= Math.min(p.base, 4.5) + (p.base >= 4.5 ? 0.15 : 0),
    );
    if (ok) return Math.round(k * 100) / 100;
  }
  return 0.6;
}
