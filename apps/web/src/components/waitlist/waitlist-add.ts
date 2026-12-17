import type { QueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { t as say } from "@/i18n";
import { api, type WaitlistEntry } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";

export const MAX_PARTY = 99;

/** A choice drawn as a chip over its (hidden) radio: filled when chosen, ringed when the keyboard is on it. */
export const CHIP =
  "flex cursor-pointer items-center justify-center border bg-card font-medium transition-colors select-none hover:bg-accent " +
  "peer-checked:border-tint peer-checked:bg-primary peer-checked:text-primary-foreground " +
  "peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50";

/** Take a party that was just added off the list again. It runs from a toast, which outlives the dialog. */
async function undoAdd(queryClient: QueryClient, venueId: string, entry: WaitlistEntry) {
  try {
    const answer = await api.cancelWaitlist(venueId, entry.id);
    queryClient.setQueryData(["waitlist", venueId], answer);
    toast.success(entry.guestName ? say("waitlist.add.undoneNamed", { name: entry.guestName }) : say("waitlist.add.undone"));
  } catch (err) {
    toast.error(errorMessage(err, say("waitlist.add.undoFailed"), { complete: true }));
  } finally {
    void queryClient.invalidateQueries({ queryKey: ["waitlist", venueId] });
  }
}

/** The ids of the parties the screen already has. */
export function knownEntryIds(queryClient: QueryClient, venueId: string): Set<string> {
  const queue = queryClient.getQueryData<{ entries: WaitlistEntry[] }>(["waitlist", venueId]);
  return new Set((queue?.entries ?? []).map((e) => e.id));
}

/** Says where in the queue the new party stands, with an Undo. The answer is the whole queue. */
export function announceAdded(
  queryClient: QueryClient,
  venueId: string,
  entries: WaitlistEntry[],
  known: Set<string>,
  who: string,
) {
  // The new party is the newest entry this screen had not seen.
  const newestFirst = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const added = newestFirst.find((entry) => !known.has(entry.id)) ?? newestFirst[0];
  const place = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).findIndex((entry) => entry.id === added?.id) + 1;
  const position = place || entries.length;
  toast.success(
    who ? say("waitlist.add.addedNamed", { name: who, position }) : say("waitlist.add.addedAt", { position }),
    added ? { action: { label: say("common.undo"), onClick: () => void undoAdd(queryClient, venueId, added) } } : undefined,
  );
}
