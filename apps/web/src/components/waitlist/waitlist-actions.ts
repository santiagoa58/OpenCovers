import type { QueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { t as say } from "@/i18n";
import { api, type Table, type WaitlistEntry } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";

/** The kind of a removal that waits for Undo (`lib/deferred.ts`). Its targets are waitlist entry ids. */
export const REMOVE_KIND = "waitlist-remove";

/** Everything a seat or a removal changes: the queue, and the screens that show tables and bookings. */
export function refresh(queryClient: QueryClient, venueId: string) {
  for (const key of ["waitlist", "agenda", "floor", "availability", "table-availability", "pacing", "preshift"]) {
    void queryClient.invalidateQueries({ queryKey: [key, venueId] });
  }
}

/**
 * Take a seat back: the walk-in is cancelled and the party waits again in the place it had (C80). It runs from a
 * toast, which outlives this screen, so it touches nothing of the component.
 */
export async function unseat(queryClient: QueryClient, venueId: string, entry: WaitlistEntry) {
  try {
    const answer = await api.unseatWaitlist(venueId, entry.id);
    queryClient.setQueryData(["waitlist", venueId], answer);
    toast.success(entry.guestName ? say("waitlist.unseatedNamed", { name: entry.guestName }) : say("waitlist.unseated"));
  } catch (err) {
    const tooLate = isApiError(err, "invalid_transition");
    toast.error(tooLate ? say("waitlist.unseatTooLate") : errorMessage(err, say("waitlist.unseatFailed")));
  } finally {
    refresh(queryClient, venueId);
  }
}

export function seatedMessage(entry: WaitlistEntry, tableIds: string[], tables: Table[] | undefined): string {
  const names = tableIds.map((id) => tables?.find((table) => table.id === id)?.name).filter((name): name is string => Boolean(name));
  const where = names.join(", ");
  if (entry.guestName) {
    return where ? say("waitlist.seatedNamedAt", { name: entry.guestName, tables: where }) : say("waitlist.seatedNamed", { name: entry.guestName });
  }
  return where ? say("waitlist.seatedAt", { tables: where }) : say("waitlist.seated");
}
