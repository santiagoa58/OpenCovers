import { useId, useRef, useState } from "react";
import { ArrowRightIcon, SearchIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n";
import type { SettingsTab } from "@/lib/settings-section";
import { COMMON_SETTINGS, searchSettings, type SettingEntry } from "./settings-index";

/**
 * The search at the top of Settings. Typing lists the settings whose name or search words match; choosing one opens
 * it where it lives. It is a combobox: the field keeps the focus, the arrow keys move through the list, Enter chooses
 * and Escape clears. When nothing matches it says so and offers the settings people look for most.
 */
export function SettingsSearch({
  entries,
  tabLabel,
  onChoose,
}: {
  /** The settings this person can open. */
  entries: SettingEntry[];
  tabLabel: (tab: SettingsTab) => string;
  onChoose: (entry: SettingEntry) => void;
}) {
  const t = useT();
  const [locale] = useLocale();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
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
  const optionId = (entry: SettingEntry) => `${id}-${entry.id}`;

  const choose = (entry: SettingEntry) => {
    setQuery("");
    setActive(0);
    onChoose(entry);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && query !== "") {
      e.preventDefault();
      setQuery("");
      setActive(0);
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

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the focus is, to close the list when it leaves the field and the list together
    <div
      className="relative max-w-xl"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDismissed(true);
      }}
      onFocus={() => setDismissed(false)}
    >
      <label htmlFor={id} className="sr-only">{t("setup.find.label")}</label>
      <div className="relative">
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[current] ? optionId(shown[current]) : undefined}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={t("setup.find.placeholder")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setDismissed(false);
          }}
          onKeyDown={onKeyDown}
          className="h-11 bg-card pr-11 pl-9 sm:h-10"
        />
        {query !== "" && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("setup.find.clear")}
            onClick={() => {
              setQuery("");
              setActive(0);
              input.current?.focus();
            }}
            // As tall as the field it sits in, so the whole right end of the field clears it.
            className="absolute top-1/2 right-0 -translate-y-1/2 text-muted-foreground hover:bg-transparent hover:text-foreground active:-translate-y-1/2 dark:hover:bg-transparent sm:right-0.5"
          >
            <XIcon aria-hidden="true" />
          </Button>
        )}
      </div>

      {/* Read out as the list changes, since the list itself is only reached with the arrow keys. */}
      <p role="status" className="sr-only">
        {open ? (none ? t("setup.find.none", { query: typed }) : t("setup.find.count", { count: found.length })) : ""}
      </p>

      {open && (
        // Above the tabs, which stay fixed under the top bar, and below the top bar itself.
        <div className="absolute inset-x-0 top-full z-[7] mt-2 animate-in rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg duration-150 fade-in-0 slide-in-from-top-1">
          {none && <p className="px-3 pt-2 pb-1.5 text-sm text-muted-foreground">{t("setup.find.none", { query: typed })}</p>}
          {/* biome-ignore lint/a11y/useSemanticElements: the list of a combobox, whose options show a name and a place; a select cannot be styled or filtered this way */}
          <div id={`${id}-list`} role="listbox" aria-label={t("setup.find.results")}>
            {shown.map((entry, index) => (
              // biome-ignore lint/a11y/useSemanticElements: an option of the combobox list above
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard chooses from the field, which keeps the focus
              <div
                key={entry.id}
                id={optionId(entry)}
                role="option"
                aria-selected={index === current}
                // Focusable, so a tap moves the focus here and not out of the search, which would close the list first.
                tabIndex={-1}
                onClick={() => choose(entry)}
                onPointerMove={() => setActive(index)}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm outline-none",
                  index === current && "bg-accent text-accent-foreground",
                )}
              >
                <span className="min-w-0">
                  <span className="block font-medium">{t(entry.title)}</span>
                  <span className="block text-xs text-muted-foreground">{t("setup.find.where", { tab: tabLabel(entry.tab) })}</span>
                </span>
                <ArrowRightIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-opacity", index === current ? "opacity-100" : "opacity-0")} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
