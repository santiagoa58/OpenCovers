import { useAgenda } from "@/hooks/use-agenda";
import { useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import type { Reservation } from "@/lib/api";
import {
  countByFilter,
  groupByService,
  isActive,
  isGone,
  matchesFilter,
  matchesWords,
  withoutTable,
  type FilterId,
} from "./agenda-list";

/** The day's bookings with everything the agenda shows about them: counts, the filtered list, its groups. */
export function useAgendaDay(venueId: string, date: string, filter: FilterId, query: string) {
  const agenda = useAgenda(venueId, date);
  const reservations = agenda.data?.reservations ?? [];
  const { data: tablesData } = useTables(venueId);
  const tableNames = new Map((tablesData?.tables ?? []).map((table) => [table.id, table.name]));

  // Booked parties whose table the floor layout on at their time does not offer.
  const displaced = new Set((useLayouts(venueId).data?.needTable ?? []).flatMap((day) => day.parties.map((party) => party.id)));
  const isDisplaced = (r: Reservation) => r.status === "booked" && displaced.has(r.id);
  const needsTable = (r: Reservation) => withoutTable(r) || isDisplaced(r);

  const active = reservations.filter(isActive);
  const needTable = active.filter(needsTable).length;
  const words = query.trim().toLocaleLowerCase();
  const visible = reservations.filter((r) => matchesFilter(r, filter, needsTable) && matchesWords(r, words, tableNames));

  return {
    agenda,
    reservations,
    tableNames,
    isDisplaced,
    active,
    needTable,
    anyWithoutTable: active.some(withoutTable),
    counts: countByFilter(reservations, active, needTable),
    words,
    // The day's list is the bookings that are still alive. The cancelled and the no-shows wait in a folded group
    // below it, so the counts above match the rows under them; a search opens the group.
    groups: groupByService(visible.filter((r) => !isGone(r))),
    gone: visible.filter(isGone),
  };
}
