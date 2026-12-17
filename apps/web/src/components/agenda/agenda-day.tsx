import { useState } from "react";
import { CalendarPlusIcon } from "lucide-react";
import { AsyncContent } from "@/components/async-content";
import { EmptyState } from "@/components/empty-state";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { Skeleton } from "@/components/ui/skeleton";
import type { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { DaySummary, GoneGroup, NoMatches, ServiceGroup } from "./agenda-groups";
import type { FilterId } from "./agenda-list";
import { AgendaToolbar } from "./agenda-toolbar";
import type { RowTargets } from "./use-row-targets";
import { useAgendaDay } from "./use-agenda-day";

function AgendaSkeleton() {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-10 w-28 rounded-full" />)}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/** An empty day in a venue with no opening hours is not "nothing booked yet": nothing can be. */
function EmptyDay({ venueId }: { venueId: string }) {
  const t = useT();
  if (useNoOpeningHours(venueId)) return <NoOpeningHours venueId={venueId} />;
  return (
    <EmptyState icon={CalendarPlusIcon} title={t("agenda.empty.title")} description={t("agenda.empty.description")} />
  );
}

/** The day's bookings: filters and search over them, grouped by service, with the cancelled folded below. */
export function AgendaDay({
  venueId,
  date,
  readOnly,
  targets,
  actions,
}: {
  venueId: string;
  date: string;
  readOnly: boolean;
  targets: RowTargets;
  actions: ReturnType<typeof useReservationActions>;
}) {
  const t = useT();
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [showGone, setShowGone] = useState<boolean | null>(null);
  const day = useAgendaDay(venueId, date, filter, query);
  const { data, isPending, isError, error, isRefetching, refetch } = day.agenda;
  const { groups, gone } = day;
  // A search shows what it finds. Otherwise the person's own choice stands; until they make one, the fold is open only when it is all the day has.
  const goneOpen = day.words !== "" || (showGone ?? groups.length === 0);
  const list = { tableNames: day.tableNames, targets, actions, readOnly, isDisplaced: day.isDisplaced, searching: query !== "" };

  return (
    <AsyncContent
      loading={isPending}
      error={isError && !data ? error : null}
      retrying={isRefetching}
      onRetry={() => void refetch()}
      what={t("agenda.loadWhat")}
      empty={day.reservations.length === 0}
      loadingContent={<AgendaSkeleton />}
      emptyContent={<EmptyDay venueId={venueId} />}
      className="space-y-6"
    >
      <div className="space-y-3">
        <AgendaToolbar
          filter={filter}
          onFilterChange={setFilter}
          counts={day.counts}
          showNeedsTable={day.needTable > 0}
          query={query}
          onQueryChange={setQuery}
        />
        {groups.length > 1 && (
          <DaySummary bookings={day.active.length} covers={day.active.reduce((n, r) => n + r.partySize, 0)} />
        )}
      </div>
      {groups.length === 0 && gone.length === 0 && (
        <NoMatches
          onClear={() => {
            setFilter("all");
            setQuery("");
          }}
        />
      )}
      {groups.map((group) => (
        // Keyed by day and filter too: another day or another filter is a new list, which fades in, not one whose rows
        // all come and go. A row that changes on its own (seated, cancelled, added) still arrives or leaves.
        <ServiceGroup key={`${date}:${filter}:${group.service}`} service={group.service} items={group.items} {...list} />
      ))}
      {gone.length > 0 && <GoneGroup key={`${date}:${filter}`} open={goneOpen} onToggle={() => setShowGone(!goneOpen)} items={gone} {...list} />}
    </AsyncContent>
  );
}
