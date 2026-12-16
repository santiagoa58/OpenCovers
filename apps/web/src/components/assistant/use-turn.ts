import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { refreshVenueData } from "@/lib/assistant-api";
import { changePhase, changesOf, type ToolCall } from "./changes";
import { rewriteCalls, runningHere, STOPPED } from "./chat-turns";
import type { AssistantChat, ChatRefs } from "./use-assistant-chat";

/** Every screen shows the venue again once a change has been applied (or has failed part of the way). */
function useRefreshWhenSettled(changes: ToolCall[], venueId: string) {
  const queryClient = useQueryClient();
  const settled = changes.filter((call) => ["applied", "failed", "undone"].includes(changePhase(call))).length;
  const seen = useRef(settled);
  useEffect(() => {
    if (settled > seen.current) void refreshVenueData(queryClient, venueId);
    seen.current = settled;
  }, [settled, queryClient, venueId]);
}

/** Where the conversation stands: which changes wait for the person, and whether something is on its way. */
export function useTurn(chat: AssistantChat, venueId: string, refs: ChatRefs, held: string[], sentHere: string[]) {
  const { messages, status, stop, setMessages } = chat;
  const changes = changesOf(messages);
  useRefreshWhenSettled(changes, venueId);
  const pending = changes.filter((call) => changePhase(call) === "pending");
  const undecided = pending.filter((call) => !held.includes(call.id) && !sentHere.includes(call.id)).length;
  // A call that runs here counts too: its answer goes on by itself, and a message in between would overtake it.
  const here = runningHere(messages);
  const working = status === "submitted" || status === "streaming" || here.length > 0 || pending.some((call) => sentHere.includes(call.id));
  const unsettled = changes.some((call) => ["pending", "queued"].includes(changePhase(call)));

  const stopAll = () => {
    for (const id of here) refs.stopped.current.add(id);
    void stop();
    setMessages((current) =>
      rewriteCalls(current, (part) => (here.includes(part.toolCallId) ? { ...part, state: "output-error", errorText: STOPPED } : null)),
    );
  };

  /** The change is taken back: all of it, or only the reservations named. */
  const markUndone = useCallback(
    (callId: string, only?: string[]) => {
      const undone = only ? { undoneIds: only } : { undone: true };
      // The assistant reads this on its next turn, so it does not go on believing the change is in place.
      setMessages((current) =>
        rewriteCalls(current, (part) =>
          part.toolCallId === callId && part.state === "output-available" ? { ...part, output: { ...(part.output as object), ...undone } } : null,
        ),
      );
    },
    [setMessages],
  );
  return { pending, undecided, working, unsettled, stopAll, markUndone };
}
