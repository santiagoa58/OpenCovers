import { useQueries } from "@tanstack/react-query";
import { useAgenda } from "@/hooks/use-agenda";
import { usePacing } from "@/hooks/use-pacing";
import { useTables } from "@/hooks/use-tables";
import { api, type FloorTable } from "@/lib/api";
import { buildPreShift, rowsForFloorTime } from "@/lib/pre-shift";

/** The ids of the reservations that hold a table on the floor right now. */
function occupyingIds(floorTables: FloorTable[]): string[] {
  return [...new Set(
    floorTables
      .filter((table) => table.occupied && table.reservationId)
      .map((table) => table.reservationId as string),
  )];
}

/** The parties of the selected time, with the load state of the agenda and of the bookings it does not list. */
export function usePreShiftRows(venueId: string, date: string, time: string, floorTables: FloorTable[]) {
  const agenda = useAgenda(venueId, date);
  const pacing = usePacing(venueId, date);
  const tables = useTables(venueId);

  // The agenda contains only bookings whose arrival date matches the selected
  // date. A reservation arriving before midnight can still hold a table after
  // midnight, so fetch any floor reservation missing from today's agenda.
  const agendaReservations = agenda.data?.reservations ?? [];
  const agendaIds = new Set(agendaReservations.map((r) => r.id));
  const missingIds = occupyingIds(floorTables).filter((id) => !agendaIds.has(id));
  const missingQueries = useQueries({
    queries: missingIds.map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
      enabled: Boolean(agenda.data),
      retry: false,
      staleTime: 15_000,
    })),
  });
  const additionalReservations = missingQueries.flatMap((query) => query.data ? [query.data] : []);
  const rows = rowsForFloorTime(
    buildPreShift(
      [...agendaReservations, ...additionalReservations],
      tables.data?.tables ?? floorTables,
      null,
    ),
    time,
    floorTables,
    pacing.data?.pacing ?? [],
  );

  return {
    agenda,
    rows,
    missingPending: Boolean(agenda.data) && missingQueries.some((query) => query.isPending),
    missingError: missingQueries.find((query) => query.isError),
    missingFetching: missingQueries.some((query) => query.isFetching),
    retryMissing: () => {
      for (const query of missingQueries) {
        if (query.isError) void query.refetch();
      }
    },
  };
}
