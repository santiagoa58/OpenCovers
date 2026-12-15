import type { MessageKey } from "@/i18n";

/**
 * The colour themes of the staff app, in the order the picker shows them. Their colours live in `src/themes.css`,
 * once for the light palette and once for the dark one; a test keeps this list and that file the same.
 */
export const APP_THEMES = ["ink", "aubergine", "playlist", "arctic", "twilight"] as const;

export type AppTheme = (typeof APP_THEMES)[number];

/** The theme a device starts with: the neutral one, where colour only ever means what a table is doing. */
export const DEFAULT_APP_THEME: AppTheme = "ink";

export function isAppTheme(value: unknown): value is AppTheme {
  return typeof value === "string" && (APP_THEMES as readonly string[]).includes(value);
}

export const APP_THEME_NAMES: Record<AppTheme, MessageKey> = {
  ink: "layout.theme.colors.ink",
  aubergine: "layout.theme.colors.aubergine",
  playlist: "layout.theme.colors.playlist",
  arctic: "layout.theme.colors.arctic",
  twilight: "layout.theme.colors.twilight",
};

/** A few words on what each theme looks like, read under its name in the picker. */
export const APP_THEME_HINTS: Record<AppTheme, MessageKey> = {
  ink: "layout.theme.colors.inkHint",
  aubergine: "layout.theme.colors.aubergineHint",
  playlist: "layout.theme.colors.playlistHint",
  arctic: "layout.theme.colors.arcticHint",
  twilight: "layout.theme.colors.twilightHint",
};
