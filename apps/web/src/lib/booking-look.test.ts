import { describe, expect, it } from "vitest";
import { ACCENTS, DEFAULT_ACCENT, accentOf, contrast, darkPaletteOf, fitAccent, lookFor, nearestCorner, themePatchFor } from "./booking-look";
import { DEFAULT_DARK_COLORS, DEFAULT_THEME, defaultThemeForm } from "./online-booking";

/** Every pair the booking page puts together, for one palette. */
function pairs(p: Record<"text" | "background" | "surface" | "muted" | "primary" | "onPrimary", string>) {
  return [
    ["text on background", p.text, p.background, 7],
    ["text on panels", p.text, p.surface, 7],
    ["secondary text on background", p.muted, p.background, 4.5],
    ["secondary text on panels", p.muted, p.surface, 4.5],
    ["accent on background", p.primary, p.background, 4.5],
    ["button text on the button", p.onPrimary, p.primary, 4.5],
  ] as const;
}

function expectReadable(picked: string) {
  const look = lookFor(picked);
  for (const palette of [look.colors, look.darkColors ?? DEFAULT_DARK_COLORS]) {
    for (const [what, fg, bg, least] of pairs(palette)) {
      expect(contrast(fg, bg), `${picked}: ${what} (${fg} on ${bg})`).toBeGreaterThanOrEqual(least);
    }
  }
}

describe("the look of the booking page from one color", () => {
  it("offers accents that are used exactly as picked", () => {
    for (const { hex } of ACCENTS) expect(fitAccent(hex)).toBe(hex);
    expect(new Set(ACCENTS.map((a) => a.hex)).size).toBe(ACCENTS.length);
  });

  it("keeps every pair of colors readable for each accent on offer, in light and in dark", () => {
    for (const { hex } of ACCENTS) expectReadable(hex);
  });

  it("keeps every pair readable for any color a venue can pick", () => {
    const hex = (v: number) => v.toString(16).padStart(2, "0");
    for (let r = 0; r <= 255; r += 51) {
      for (let g = 0; g <= 255; g += 51) {
        for (let b = 0; b <= 255; b += 51) expectReadable(`#${hex(r)}${hex(g)}${hex(b)}`);
      }
    }
  });

  it("darkens a pale pick until white text reads on it, and leaves a fitted color alone", () => {
    const fitted = fitAccent("#ffe066");
    expect(fitted).not.toBe("#ffe066");
    expect(contrast(fitted, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(fitAccent(fitted)).toBe(fitted);
    expect(fitAccent("#FFFFFF")).toBe(fitAccent("#ffffff"));
    expect(fitAccent("nonsense")).toBe(DEFAULT_ACCENT);
  });

  it("gives the built-in look for the built-in accent, so no theme is stored", () => {
    expect(lookFor(DEFAULT_ACCENT)).toEqual({ colors: DEFAULT_THEME.colors, darkColors: null });
    expect(accentOf(defaultThemeForm())).toBe(DEFAULT_ACCENT);
    expect(darkPaletteOf(defaultThemeForm())).toEqual(DEFAULT_DARK_COLORS);
  });

  it("recognises a look it made, and not one whose colors were set by hand", () => {
    const made = { ...defaultThemeForm(), ...themePatchFor("#1f5c45") };
    expect(accentOf(made)).toBe("#1f5c45");
    expect(accentOf({ ...made, colors: { ...made.colors, background: "#fafafa" } })).toBeNull();
    expect(accentOf({ ...made, darkColors: null })).toBeNull();
    // A hand-made look with no dark palette stays light for a visitor in dark mode.
    const byHand = { ...made, colors: { ...made.colors, background: "#fafafa" }, darkColors: null };
    expect(darkPaletteOf(byHand)).toEqual(byHand.colors);
  });

  it("gives a grey accent plain greys", () => {
    const { colors } = lookFor("#444444");
    for (const value of Object.values(colors)) {
      const channels = [1, 3, 5].map((at) => Number.parseInt(value.slice(at, at + 2), 16));
      expect(Math.max(...channels) - Math.min(...channels)).toBeLessThanOrEqual(1);
    }
  });

  it("moves corners saved as any number of pixels to the nearest style", () => {
    expect([0, 4, 8, 12, 13, 24].map((radius) => nearestCorner(radius).id)).toEqual(["square", "square", "soft", "soft", "round", "round"]);
  });
});
