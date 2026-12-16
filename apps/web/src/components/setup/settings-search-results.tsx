import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import type { SettingsTab } from "@/lib/settings-section";
import type { SettingEntry } from "./settings-index";

function SearchOption({ entry, id, selected, tabLabel, onChoose, onHover }: {
  entry: SettingEntry;
  id: string;
  selected: boolean;
  tabLabel: (tab: SettingsTab) => string;
  onChoose: () => void;
  onHover: () => void;
}) {
  const t = useT();
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      // Focusable, so a tap moves the focus here and not out of the search, which would close the list first.
      tabIndex={-1}
      onClick={onChoose}
      // The keyboard chooses from the field, which keeps the focus; Enter here is for an option that took it anyway.
      onKeyDown={(event) => {
        if (event.key === "Enter") onChoose();
      }}
      onPointerMove={onHover}
      className={cn(
        "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm outline-none",
        selected && "bg-accent text-accent-foreground",
      )}
    >
      <span className="min-w-0">
        <span className="block font-medium">{t(entry.title)}</span>
        <span className="block text-xs text-muted-foreground">{t("setup.find.where", { tab: tabLabel(entry.tab) })}</span>
      </span>
      <ArrowRightIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-opacity", selected ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

/** The list under the search field: the matches, or the settings people look for most when nothing matches. */
export function SearchResults({ listId, shown, current, none, typed, tabLabel, onChoose, onHover }: {
  listId: string;
  shown: SettingEntry[];
  current: number;
  none: boolean;
  typed: string;
  tabLabel: (tab: SettingsTab) => string;
  onChoose: (entry: SettingEntry) => void;
  onHover: (index: number) => void;
}) {
  const t = useT();
  return (
    // Above the tabs, which stay fixed under the top bar, and below the top bar itself.
    <div className="absolute inset-x-0 top-full z-[7] mt-2 animate-in rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg duration-150 fade-in-0 slide-in-from-top-1">
      {none && <p className="px-3 pt-2 pb-1.5 text-sm text-muted-foreground">{t("setup.find.none", { query: typed })}</p>}
      <div id={`${listId}-list`} role="listbox" aria-label={t("setup.find.results")}>
        {shown.map((entry, index) => (
          <SearchOption
            key={entry.id}
            entry={entry}
            id={`${listId}-${entry.id}`}
            selected={index === current}
            tabLabel={tabLabel}
            onChoose={() => onChoose(entry)}
            onHover={() => onHover(index)}
          />
        ))}
      </div>
    </div>
  );
}
