import { readUrlParam, setUrlParams, subscribeUrl, type HistoryMode } from "@/lib/url-state";

/** The tabs of Settings, in the order they are shown: what a restaurant changes most comes first. */
export const SETTINGS_TABS = ["room", "venue", "appearance", "extras"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** The rows of the Extras tab. Each one is closed until it is asked for. */
export const SETTINGS_EXTRAS = ["online", "email", "profile", "outside", "developers"] as const;
export type SettingsExtra = (typeof SETTINGS_EXTRAS)[number];

export interface SettingsPlace {
  tab: SettingsTab;
  /** The row of Extras to open. */
  extra?: SettingsExtra;
  /** The id of the card to scroll to, for a place further down its tab. */
  anchor?: string;
}

/**
 * Where every name a link may carry lives now. `online` and `developers` were tabs of their own before the screen was
 * reordered; the links to them (in the app, in bookmarks, in a shared address) keep working and open their row.
 */
const PLACES: Record<string, SettingsPlace> = {
  room: { tab: "room" },
  tables: { tab: "room" },
  services: { tab: "room" },
  floor: { tab: "room" },
  layouts: { tab: "room", anchor: "settings-layouts" },
  venue: { tab: "venue" },
  appearance: { tab: "appearance" },
  extras: { tab: "extras" },
  online: { tab: "extras", extra: "online" },
  email: { tab: "extras", extra: "email" },
  profile: { tab: "extras", extra: "profile" },
  outside: { tab: "extras", extra: "outside" },
  developers: { tab: "extras", extra: "developers" },
};

/** The tab, and the row of Extras, that a `section` value of the address names. Undefined for a name nobody knows. */
export const placeForSection = (section: string | null): SettingsPlace | undefined =>
  section ? PLACES[section] : undefined;

/**
 * What a link to `target` writes in the address. A row of Extras keeps its own name there, so a reload opens the row
 * again, and so does a place with a card to scroll to; anything else is named by its tab.
 */
export const sectionForTarget = (target: string): string | undefined => {
  const place = PLACES[target];
  if (!place) return undefined;
  return place.anchor ? target : (place.extra ?? place.tab);
};

export const readSectionParam = (): string | null => readUrlParam("section");
export const setSectionParam = (id: string | null, mode: HistoryMode = "replace"): void =>
  setUrlParams({ section: id }, mode);
export const subscribeSectionParam = subscribeUrl;
