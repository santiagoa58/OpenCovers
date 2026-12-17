import { useState, type KeyboardEvent } from "react";
import { useLocale } from "@/i18n";
import { COMMON_SETTINGS, searchSettings, type SettingEntry } from "./settings-index";

/** What the search of Settings has found for the words typed, which result is highlighted, and how keys move it. */
export function useSettingsSearch(entries: SettingEntry[], onChoose: (entry: SettingEntry) => void) {
  const [locale] = useLocale();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Closed by leaving the field with the words still in it; typing or coming back opens it again.
  const [dismissed, setDismissed] = useState(false);

  const typed = query.trim();
  const found = searchSettings(typed, entries, locale);
  const none = typed !== "" && found.length === 0;
  const shown = none ? entries.filter((entry) => COMMON_SETTINGS.includes(entry.id)) : found;
  const open = typed !== "" && !dismissed;
  const current = Math.min(active, shown.length - 1);

  const clear = () => {
    setQuery("");
    setActive(0);
  };

  const choose = (entry: SettingEntry) => {
    clear();
    onChoose(entry);
  };

  const type = (value: string) => {
    setQuery(value);
    setActive(0);
    setDismissed(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && query !== "") {
      e.preventDefault();
      clear();
      return;
    }
    if (!open || shown.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(shown[current]);
    }
  };

  return { query, typed, found, none, shown, open, current, setActive, setDismissed, clear, choose, type, onKeyDown };
}
