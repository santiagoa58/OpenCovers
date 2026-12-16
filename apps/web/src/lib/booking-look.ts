import { DEFAULT_DARK_COLORS, DEFAULT_THEME, type ColorKey, type Font, type ThemeForm } from "@/lib/online-booking";

/**
 * The look of the booking page, from one color.
 *
 * A venue picks an accent; the text, panels, borders and the dark mode are worked out from it here. Nobody chooses
 * seven colors by hand, so no combination can come out hard to read: every pair the page puts together (text on the
 * background, the button's text on the button, the accent on the background) keeps a contrast of 4.5 to 1 or more in
 * both palettes. The engine stores the result as an ordinary theme (ADR-0017 section 5); it knows nothing of accents.
 */

type Palette = Record<ColorKey, string>;

/** The accent of the built-in look. Picking it stores no theme at all. */
export const DEFAULT_ACCENT: string = DEFAULT_THEME.colors.primary;

/** Accents chosen to sit well beside food and wood: deep, a little muted, each readable on white as it is. */
export const ACCENTS = [
  { id: "aubergine", hex: DEFAULT_ACCENT },
  { id: "wine", hex: "#8a1c3a" },
  { id: "terracotta", hex: "#a8472a" },
  { id: "ochre", hex: "#8a5a00" },
  { id: "olive", hex: "#55651f" },
  { id: "forest", hex: "#1f5c45" },
  { id: "teal", hex: "#0f5f6b" },
  { id: "navy", hex: "#1f3f7a" },
  { id: "indigo", hex: "#4a3a8c" },
  { id: "graphite", hex: "#2f3136" },
] as const;
export type AccentId = (typeof ACCENTS)[number]["id"];

/** Three corner styles in place of a number of pixels. */
export const CORNERS = [
  { id: "square", radius: 2 },
  { id: "soft", radius: 8 },
  { id: "round", radius: 16 },
] as const;
export type CornerId = (typeof CORNERS)[number]["id"];

/** The corner style closest to a number of pixels; the first of two equally close. */
export function nearestCorner(radius: number): (typeof CORNERS)[number] {
  let best: (typeof CORNERS)[number] = CORNERS[1];
  for (const corner of CORNERS) {
    if (Math.abs(corner.radius - radius) < Math.abs(best.radius - radius)) best = corner;
  }
  return best;
}

const HEX = /^#[0-9a-f]{6}$/;

function luminance(hex: string): number {
  const channel = (at: number) => {
    const v = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The WCAG contrast ratio of two `#rrggbb` colors. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Where the hue sits on the color wheel, in sixths of a turn: the channel that is largest decides. */
function hueSector(r: number, g: number, b: number, max: number, d: number): number {
  if (max === r) return ((g - b) / d) % 6;
  if (max === g) return (b - r) / d + 2;
  return (r - g) / d + 4;
}

/** Hue in degrees, saturation and lightness from 0 to 1. */
function toHsl(hex: string): [h: number, s: number, l: number] {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = hueSector(r, g, b, max, d) * 60;
  return [h < 0 ? h + 360 : h, s, l];
}

/** The base color channels for the sixth of the wheel the hue falls in. */
function rgbOfSector(h: number, c: number, x: number): [number, number, number] {
  if (h < 60) return [c, x, 0];
  if (h < 120) return [x, c, 0];
  if (h < 180) return [0, c, x];
  if (h < 240) return [0, x, c];
  if (h < 300) return [x, 0, c];
  return [c, 0, x];
}

function fromHsl(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = rgbOfSector(h, c, x);
  const hex = (v: number) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * The picked color as the page can use it: unchanged when white text reads on it, otherwise the same hue made darker
 * step by step until it does. A pale yellow becomes a deep ochre; a color that already works stays as it is, so
 * fitting twice changes nothing.
 */
export function fitAccent(picked: string): string {
  const hex = picked.toLowerCase();
  if (!HEX.test(hex)) return DEFAULT_ACCENT;
  if (contrast(hex, "#ffffff") >= 4.5) return hex;
  const [h, s] = toHsl(hex);
  let l = toHsl(hex)[2];
  let fitted = hex;
  while (contrast(fitted, "#ffffff") < 4.5 && l > 0) {
    l = Math.max(0, l - 0.01);
    fitted = fromHsl(h, s, l);
  }
  return fitted;
}

/**
 * Both palettes for an accent. The neutrals carry a trace of the accent's hue, which is what makes a page look made
 * of one piece; a grey accent gives plain greys. The built-in accent gives the built-in look and no dark palette of
 * its own, so the widget keeps using its stylesheet.
 */
export function lookFor(picked: string): { colors: Palette; darkColors: Palette | null } {
  const accent = fitAccent(picked);
  if (accent === DEFAULT_ACCENT) return { colors: { ...DEFAULT_THEME.colors }, darkColors: null };
  const [h, s] = toHsl(accent);
  const tint = (most: number, l: number) => fromHsl(h, Math.min(s, most), l);
  return {
    colors: {
      primary: accent,
      onPrimary: "#ffffff",
      background: "#ffffff",
      surface: tint(0.18, 0.96),
      text: tint(0.15, 0.11),
      muted: tint(0.08, 0.36),
      border: tint(0.14, 0.8),
    },
    darkColors: {
      primary: tint(0.6, 0.8),
      onPrimary: tint(0.5, 0.14),
      background: tint(0.1, 0.09),
      surface: tint(0.1, 0.14),
      text: tint(0.12, 0.93),
      muted: tint(0.08, 0.66),
      border: tint(0.1, 0.28),
    },
  };
}

const same = (a: Palette, b: Palette) => (Object.keys(a) as ColorKey[]).every((k) => a[k].toLowerCase() === b[k].toLowerCase());

/**
 * The accent a saved look was made from, or null for a look whose colors were once set one by one. Such a look is
 * shown as it is until the venue picks a color.
 */
export function accentOf(theme: Pick<ThemeForm, "colors" | "darkColors">): string | null {
  const accent = theme.colors.primary.toLowerCase();
  if (!HEX.test(accent) || fitAccent(accent) !== accent) return null;
  const look = lookFor(accent);
  const dark = look.darkColors ?? DEFAULT_DARK_COLORS;
  return same(theme.colors, look.colors) && same(theme.darkColors ?? DEFAULT_DARK_COLORS, dark) ? accent : null;
}

/** The form's theme fields for an accent: both palettes, and no separate corners or font for dark mode. */
export function themePatchFor(picked: string): Pick<ThemeForm, "colors" | "darkColors" | "darkRadius" | "darkFont"> {
  return { ...lookFor(picked), darkRadius: "", darkFont: "" };
}

/** The palette a visitor in dark mode sees: the look's own, the built-in one, or the light one when the look has none. */
export function darkPaletteOf(theme: Pick<ThemeForm, "colors" | "darkColors">): Palette {
  if (theme.darkColors) return theme.darkColors;
  return same(theme.colors, DEFAULT_THEME.colors) ? DEFAULT_DARK_COLORS : theme.colors;
}

export const FONT_ORDER: readonly Font[] = ["system", "serif", "rounded"];
