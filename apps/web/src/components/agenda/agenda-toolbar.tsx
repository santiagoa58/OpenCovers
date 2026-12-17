import { SearchIcon } from "lucide-react";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n";
import { FILTERS, filterTone, type FilterId } from "./agenda-list";

/** The day's counts are also its filters: one tap narrows the list to who is still to arrive or seated. */
export function AgendaToolbar({
  filter,
  onFilterChange,
  counts,
  showNeedsTable,
  anyWithoutTable,
  query,
  onQueryChange,
}: {
  filter: FilterId;
  onFilterChange: (filter: FilterId) => void;
  counts: Record<FilterId, number>;
  showNeedsTable: boolean;
  anyWithoutTable: boolean;
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <FilterChips
        label={t("agenda.filter.label")}
        data-testid="agenda-filters"
        className="-mx-4 px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
        value={filter}
        // A second tap on the filter that is on goes back to the whole day.
        onChange={(id) => onFilterChange(id === filter ? "all" : id)}
        options={FILTERS.filter(({ id }) => id !== "needsTable" || showNeedsTable).map(({ id, labelKey }) => ({
          value: id,
          label: t(labelKey),
          count: counts[id],
          tone: filterTone(id, anyWithoutTable),
        }))}
      />
      <div className="relative md:w-72">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t("agenda.search")}
          aria-label={t("agenda.search")}
          className="pl-9"
        />
      </div>
    </div>
  );
}
