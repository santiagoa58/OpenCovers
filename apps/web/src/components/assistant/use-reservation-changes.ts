import { useQuery } from "@tanstack/react-query";
import { previewReservationChanges } from "@/lib/assistant-api";
import type { ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/** The day can change on another device while the card waits, so the card keeps asking what the change would do. */
const REFRESH_MS = 20_000;

/** What a proposed change of reservations would do as things are now. */
export function useReservationChanges(call: ToolCall, pending: boolean) {
  const { venueId } = useAssistantSession();
  return useQuery({
    queryKey: ["reservation-changes", venueId, call.id],
    queryFn: () => previewReservationChanges(venueId, call.input),
    enabled: pending && call.name === "changeReservations",
    refetchInterval: REFRESH_MS,
  });
}
