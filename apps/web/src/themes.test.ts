import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_THEMES, DEFAULT_APP_THEME } from "@/lib/app-themes";
import { contrast } from "@/lib/booking-look";

const css = readFileSync(resolve(__dirname, "themes.css"), "utf8");

/** The colours a theme chooses, read from the rule whose selector list starts with `selector`. */
function seeds(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector}`);
  if (start < 0) throw new Error(`themes.css has no rule for ${selector}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));
}

const light = (theme: string) => seeds(theme === DEFAULT_APP_THEME ? ":root," : `[data-theme="${theme}"] {`);
const dark = (theme: string) => seeds(theme === DEFAULT_APP_THEME ? ".dark," : `.dark[data-theme="${theme}"],`);

const SEEDS = [
  "accent",
  "accent-foreground",
  "background",
  "brand",
  "card",
  "destructive",
  "foreground",
  "info",
  "muted-foreground",
  "primary",
  "primary-foreground",
  "ring",
  "sidebar",
  "sidebar-accent",
  "sidebar-foreground",
  "sidebar-primary",
  "state-late",
  "state-late-foreground",
  "state-over",
  "state-reserved",
  "state-seated",
  "success",
  "tint",
  "warning",
];

/**
 * Text on its surface: [text, surface, least contrast]. `tint` is the theme's own colour where it is read against
 * the page (a link, an icon, an outline); `primary` is a fill and only carries `primary-foreground`. The signal
 * colours are read on the page and on a card; a focus ring and the mark only have to be seen (3 to 1).
 */
const PAIRS: [string, string, number][] = [
  ["foreground", "background", 7],
  ["foreground", "card", 7],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "card", 4.5],
  ["muted-foreground", "accent", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["tint", "background", 4.5],
  ["tint", "card", 4.5],
  ["tint", "accent", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["sidebar-foreground", "sidebar", 7],
  ["sidebar-foreground", "sidebar-accent", 4.5],
  ["sidebar-primary", "sidebar", 4.5],
  ["sidebar-primary", "sidebar-accent", 4.5],
  ["brand", "background", 3],
  ["ring", "background", 3],
  ["ring", "card", 3],
  ...["destructive", "success", "warning", "info"].flatMap((signal): [string, string, number][] => [
    [signal, "background", 4.5],
    [signal, "card", 4.5],
  ]),
  ["state-late-foreground", "state-late", 7],
];

/** What a table is doing is a solid fill with white writing on it (amber, the late one, carries its own dark text). */
const WHITE_ON = ["state-reserved", "state-seated", "state-over"];

/** Every pair of a palette that is under its least contrast, named by theme, palette and pair. */
function unreadableIn(theme: string, mode: string, colors: Record<string, string>): string[] {
  const checks: [string, string, number][] = [...PAIRS.map(([text, surface, least]): [string, string, number] => [text, surface, least]), ...WHITE_ON.map((fill): [string, string, number] => ["white", fill, 4.5])];
  return checks.flatMap(([text, surface, least]) => {
    const ratio = contrast(text === "white" ? "#ffffff" : colors[text], colors[surface]);
    return ratio >= least ? [] : [`${theme} ${mode}: ${text} on ${surface} is ${ratio.toFixed(2)}, needs ${least}`];
  });
}

describe("colour themes", () => {
  it("has a rule in themes.css for every theme in the picker, and no other", () => {
    const named = new Set([...css.matchAll(/\[data-theme="([a-z]+)"\]/g)].map((match) => match[1]));
    expect([...named].sort()).toEqual([...APP_THEMES].sort());
  });

  it("applies the stored theme before the page paints, from the same list", () => {
    const init = readFileSync(resolve(__dirname, "../public/theme-init.js"), "utf8");
    const listed = /var THEMES = (\[[^\]]+\]);/.exec(init)?.[1];
    expect(JSON.parse(listed ?? "[]")).toEqual([...APP_THEMES]);
  });

  it("chooses every colour in both palettes of every theme, so none is left over from another theme", () => {
    for (const theme of APP_THEMES) {
      for (const [mode, read] of [["light", light], ["dark", dark]] as const) {
        expect(Object.keys(read(theme)).sort(), `${theme} ${mode}`).toEqual(SEEDS);
      }
    }
  });

  it("can write in white on every theme's red in the light palette, where red is also a button", () => {
    for (const theme of APP_THEMES) {
      expect(contrast("#ffffff", light(theme).destructive), theme).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps text readable on its surface in both palettes of every theme", () => {
    const unreadable = [...APP_THEMES].flatMap((theme) => [...unreadableIn(theme, "light", light(theme)), ...unreadableIn(theme, "dark", dark(theme))]);
    expect(unreadable).toEqual([]);
  });
});
