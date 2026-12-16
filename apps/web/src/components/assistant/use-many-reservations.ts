import { useQueries } from "@tanstack/react-query";
import { api, type Reservation } from "@/lib/api";
import { reservationIdsOf, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/** Every reservation of a bulk change as it is now, the earliest first, read from the staff API and not from the chat. */
export function useManyReservations(call: ToolCall) {
  const { venueId } = useAssistantSession();
  const results = useQueries({
    queries: (call.name === "changeManyReservations" ? reservationIdsOf(call) : []).map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
    })),
  });
  const reservations = results
    .map((result) => result.data)
    .filter((row): row is Reservation => row !== undefined)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || (a.guest.name ?? "").localeCompare(b.guest.name ?? ""));
  return {
    reservations,
    loading: results.some((result) => !result.data && result.isFetching),
    missing: results.filter((result) => result.isError && !result.data).length,
    error: results.find((result) => result.isError && !result.data)?.error,
    again: () => {
      for (const result of results) if (!result.data) void result.refetch();
    },
  };
}
