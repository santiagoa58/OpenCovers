import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useAgenda } from "@/hooks/use-agenda";
import { useFloor } from "@/hooks/use-floor";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useLayouts } from "@/hooks/use-layouts";
import { api } from "@/lib/api";
import { seatedCovers } from "./room-counts";
import { arrivingNear, LATE_AFTER_MINUTES, minutes, shownInService } from "./service-times";

/** The room at the chosen moment: its tables and pieces, the day's reservations, and what follows from them. */
export function useFloorData(venueId: string, { date, time, live }: { date: string; time: string; live: boolean }) {
  const floor = useFloor(venueId, date, time, live);
  const { data: itemsData } = useFloorItems(venueId);
  const shownAt = live ? undefined : { date, time };
  const layouts = useLayouts(venueId, shownAt);
  const agenda = useAgenda(venueId, date);
  // A table free at this instant can still be too short a gap for a full booking before the next party.
  const bookingAvailability = useQuery({
    queryKey: ["table-availability", venueId, date, time, 1],
    queryFn: () => api.getTableAvailability(venueId, date, time, 1),
    placeholderData: keepPreviousData,
  });

  const tables = floor.data?.tables ?? [];
  const reservations = agenda.data?.reservations ?? [];
  const bookability = new Map((bookingAvailability.data?.tables ?? []).map((table) => [table.id, table.available]));
  const now = minutes(time);
  const bookingTables = tables.map((table) => ({
    ...table,
    bookable: bookability.get(table.id),
    late: live && table.state === "reserved" && table.time !== undefined && now - minutes(table.time) >= LATE_AFTER_MINUTES,
  }));
  return {
    floor,
    layouts,
    shownAt,
    tables,
    reservations,
    items: itemsData?.items ?? [],
    bookingTables,
    availabilityError: bookingAvailability.isError,
    tableNames: new Map(tables.map((table) => [table.id, table.name])),
    inService: shownInService(reservations, time),
    seatedCovers: seatedCovers(bookingTables),
    arriving: arrivingNear(reservations, now),
    byId: (id: string | undefined) => reservations.find((r) => r.id === id),
  };
}

export type FloorData = ReturnType<typeof useFloorData>;
