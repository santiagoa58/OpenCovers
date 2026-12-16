import { translateIn, LOCALES, type Locale, type MessageKey } from "@/i18n";
import type { SettingsExtra, SettingsTab } from "@/lib/settings-section";

/**
 * Every setting the search of Settings can find: its name, the tab it lives in (and the row of Extras to open), the
 * element to scroll to, and the words people type when they look for it. The list is written by hand, in the order
 * of the screen, because the cards load their data late and cannot be asked what they hold.
 */
export interface SettingEntry {
  id: string;
  title: MessageKey;
  keywords: MessageKey;
  tab: SettingsTab;
  extra?: SettingsExtra;
  /** The id of the element on the page. */
  anchor: string;
}

export const SETTINGS_INDEX: SettingEntry[] = [
  { id: "tables", title: "setup.find.tables", keywords: "setup.find.kw.tables", tab: "room", anchor: "settings-tables" },
  { id: "hours", title: "setup.find.hours", keywords: "setup.find.kw.hours", tab: "room", anchor: "settings-services" },
  { id: "floor", title: "setup.find.floor", keywords: "setup.find.kw.floor", tab: "room", anchor: "settings-floor" },
  { id: "layouts", title: "setup.find.layouts", keywords: "setup.find.kw.layouts", tab: "room", anchor: "settings-layouts" },
  { id: "closed", title: "setup.find.closed", keywords: "setup.find.kw.closed", tab: "venue", anchor: "settings-closed" },
  { id: "limits", title: "setup.find.limits", keywords: "setup.find.kw.limits", tab: "venue", anchor: "settings-limits" },
  { id: "rules", title: "setup.find.rules", keywords: "setup.find.kw.rules", tab: "venue", anchor: "settings-rules" },
  { id: "overbooking", title: "setup.find.overbooking", keywords: "setup.find.kw.overbooking", tab: "venue", anchor: "settings-overbooking" },
  { id: "identity", title: "setup.find.identity", keywords: "setup.find.kw.identity", tab: "venue", anchor: "settings-identity" },
  { id: "theme", title: "setup.find.theme", keywords: "setup.find.kw.theme", tab: "appearance", anchor: "settings-theme" },
  { id: "mode", title: "setup.find.mode", keywords: "setup.find.kw.mode", tab: "appearance", anchor: "settings-mode" },
  { id: "language", title: "setup.find.language", keywords: "setup.find.kw.language", tab: "appearance", anchor: "settings-language" },
  { id: "timeFormat", title: "setup.find.timeFormat", keywords: "setup.find.kw.timeFormat", tab: "appearance", anchor: "settings-time-format" },
  { id: "online", title: "setup.find.online", keywords: "setup.find.kw.online", tab: "extras", extra: "online", anchor: "settings-online" },
  { id: "onlineParty", title: "setup.find.onlineParty", keywords: "setup.find.kw.onlineParty", tab: "extras", extra: "online", anchor: "settings-online-party" },
  { id: "onlineColor", title: "setup.find.onlineColor", keywords: "setup.find.kw.onlineColor", tab: "extras", extra: "online", anchor: "settings-online-color" },
  { id: "embed", title: "setup.find.embed", keywords: "setup.find.kw.embed", tab: "extras", extra: "online", anchor: "settings-online-embed" },
  { id: "email", title: "setup.find.email", keywords: "setup.find.kw.email", tab: "extras", extra: "email", anchor: "settings-email" },
  { id: "profile", title: "setup.find.profile", keywords: "setup.find.kw.profile", tab: "extras", extra: "profile", anchor: "settings-profile" },
  { id: "outside", title: "setup.find.outside", keywords: "setup.find.kw.outside", tab: "extras", extra: "outside", anchor: "settings-outside" },
  { id: "keys", title: "setup.find.keys", keywords: "setup.find.kw.keys", tab: "extras", extra: "developers", anchor: "settings-developers" },
];

/** What people look for most, offered when a search finds nothing. */
export const COMMON_SETTINGS = ["hours", "closed", "theme"];

/** Lower case, without accents, and with anything that is not a letter or a digit read as a space. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const wordsOf = (entry: SettingEntry, key: "title" | "keywords", locales: readonly Locale[]) =>
  locales.flatMap((locale) => normalize(translateIn(locale, entry[key])).split(" ")).filter(Boolean);

/**
 * The settings that match what was typed, best first. Every word typed has to begin a word of the setting's name or
 * of its search words, in either language: someone who thinks "horario" finds Opening hours on an English screen.
 * A match in the name, in the language on screen, comes before a match in the search words.
 */
export function searchSettings(query: string, entries: SettingEntry[], locale: Locale, limit = 6): SettingEntry[] {
  const typed = normalize(query).split(" ").filter(Boolean);
  if (typed.length === 0) return [];
  const starts = (words: string[], token: string) => words.some((word) => word.startsWith(token));
  return entries
    .map((entry, order) => {
      const shown = wordsOf(entry, "title", [locale]);
      const all = [...wordsOf(entry, "title", LOCALES), ...wordsOf(entry, "keywords", LOCALES)];
      if (!typed.every((token) => starts(all, token))) return null;
      return { entry, order, rank: typed.every((token) => starts(shown, token)) ? 0 : 1 };
    })
    .filter((match) => match !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, limit)
    .map((match) => match.entry);
}
