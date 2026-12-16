import { useId, useRef } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT, type Translate } from "@/i18n";
import type { SettingsTab } from "@/lib/settings-section";
import type { SettingEntry } from "./settings-index";
import { SearchResults } from "./settings-search-results";
import { useSettingsSearch } from "./use-settings-search";

/** The line read out as the list changes, since the list itself is only reached with the arrow keys. */
function ClearButton({ onClear }: { onClear: () => void }) {
  const t = useT();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t("setup.find.clear")}
      onClick={onClear}
      // As tall as the field it sits in, so the whole right end of the field clears it.
      className="absolute top-1/2 right-0 -translate-y-1/2 text-muted-foreground hover:bg-transparent hover:text-foreground active:-translate-y-1/2 dark:hover:bg-transparent sm:right-0.5"
    >
      <XIcon aria-hidden="true" />
    </Button>
  );
}

function searchAnnouncement(open: boolean, none: boolean, typed: string, count: number, t: Translate): string {
  if (!open) return "";
  return none ? t("setup.find.none", { query: typed }) : t("setup.find.count", { count });
}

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
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const search = useSettingsSearch(entries, onChoose);
  const { open, shown, current } = search;
  const highlighted = open ? shown[current] : undefined;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only watches where the focus is, to close the list when it leaves the field and the list together
    <div
      className="relative max-w-xl"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) search.setDismissed(true);
      }}
      onFocus={() => search.setDismissed(false)}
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
          aria-activedescendant={highlighted ? `${id}-${highlighted.id}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={t("setup.find.placeholder")}
          value={search.query}
          onChange={(e) => search.type(e.target.value)}
          onKeyDown={search.onKeyDown}
          className="h-11 bg-card pr-11 pl-9 sm:h-10"
        />
        {search.query !== "" && (
          <ClearButton
            onClear={() => {
              search.clear();
              input.current?.focus();
            }}
          />
        )}
      </div>

      <p role="status" className="sr-only">
        {searchAnnouncement(open, search.none, search.typed, search.found.length, t)}
      </p>

      {open && (
        <SearchResults
          listId={id}
          shown={shown}
          current={current}
          none={search.none}
          typed={search.typed}
          tabLabel={tabLabel}
          onChoose={search.choose}
          onHover={search.setActive}
        />
      )}
    </div>
  );
}
