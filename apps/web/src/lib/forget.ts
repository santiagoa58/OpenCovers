import type { QueryClient } from "@tanstack/react-query";
import { useFloorDraftStore } from "@/components/setup/floor-draft";
import { flushDeferred, resetDeferred } from "@/lib/deferred";
import { authClient } from "@/lib/auth-client";
import { errorMessage } from "@/lib/error-message";
import { t } from "@/i18n";
import { toast } from "@/lib/toast";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { useAssistantStore } from "@/stores/assistant-store";
import { useSeatingStore } from "@/stores/seating-store";
import { useUiStore } from "@/stores/ui-store";

/**
 * Forget what this browser holds about the restaurants of the person who was signed in. A phone at the door is
 * shared: whoever signs in next must not see, even for a moment, the lists the person before them had open.
 *
 * What goes: everything the screens have read, the notices (they name guests), a floor plan being arranged, the
 * unfinished seating plans, the assistant's conversations, changes still waiting for Undo and the restaurant that was open. What stays is the
 * device's own: language, time format, colors and the folded sidebar.
 */
export function forgetPerson(queryClient: QueryClient): void {
  // A change that waits for Undo can no longer be sent in that person's name, so it is not sent and they are told.
  const dropped = resetDeferred();
  toast.dismiss();
  if (dropped > 0) toast.warning(t("undo.signedOutUnsaved", { count: dropped }));
  // Emptied first, then dropped: a screen that is still on the page reads again instead of keeping what it had.
  void queryClient.resetQueries();
  queryClient.removeQueries({ type: "inactive" });
  queryClient.getMutationCache().clear();
  useFloorDraftStore.getState().forget();
  useSeatingStore.getState().forget();
  useChatsStore.getState().forget();
  useAssistantStore.getState().setOpen(false);
  useUiStore.getState().forgetVenue();
}

/**
 * Drop what was read of a restaurant the person has left for another one. Coming back reads it fresh, so a floor or
 * an agenda from before the switch is never shown as if it were now.
 */
export function forgetVenue(queryClient: QueryClient, venueId: string): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey.includes(venueId) });
}

const beforeSignOut = new Set<() => Promise<void>>();

/**
 * Something a screen holds back for a few seconds (the assistant's approved cancellation) registers how to send it
 * now. Returns the way to take the registration back.
 */
export function onBeforeSignOut(send: () => Promise<void>): () => void {
  beforeSignOut.add(send);
  return () => void beforeSignOut.delete(send);
}

/**
 * Sign out from the menu. A change that waits for Undo is sent first, while the person may still send it: after the
 * sign-out the server would refuse it, and the reservation they cancelled would still be there. A sign-out that did
 * not happen is said, because on a shared device the person must not walk away believing it did.
 */
export async function signOut(): Promise<void> {
  // Each one reports its own failure, so one that could not be sent does not keep the person signed in.
  await Promise.allSettled([flushDeferred(), ...[...beforeSignOut].map((send) => send())]);
  let failure: unknown;
  try {
    // The client answers `{ error }` when the server refuses, and throws when no answer comes back at all.
    failure = (await authClient.signOut())?.error;
  } catch (error) {
    failure = error;
  }
  if (failure) toast.error(errorMessage(failure, t("layout.topbar.signOutFailed")));
}
