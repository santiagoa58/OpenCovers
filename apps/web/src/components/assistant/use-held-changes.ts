import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Reservation } from "@/lib/api";
import { refreshVenueData } from "@/lib/assistant-api";
import { undoWindow } from "@/lib/deferred";
import { onBeforeSignOut } from "@/lib/forget";
import { toast } from "@/lib/toast";
import { t as say } from "@/i18n";
import { changeKind, changePhase, changesOf, isFinal, sendFinalChange, type ToolCall } from "./changes";
import { heldWords, sentWords } from "./held";
import type { ChatRefs, LatestChat } from "./use-assistant-chat";

/** The changes with no way back that the person applied, and are still in the few seconds before they are sent. */
type Holding = Map<string, { call: ToolCall; timer: ReturnType<typeof setTimeout> | null; until: number | null }>;

/** The notice that carries Undo for a held change while the panel is closed. */
const holdToast = (callId: string) => `assistant-hold-${callId}`;

/**
 * Closing the panel neither loses a held change the person applied nor cuts its Undo short: the window goes on
 * as the card promised, and Undo moves to a notice on the screen. Opening the panel again brings the card back.
 */
function useHoldNotices(holding: RefObject<Holding>, open: boolean, release: (callId: string) => void) {
  useEffect(() => {
    for (const [callId, entry] of holding.current) {
      if (open) {
        toast.dismiss(holdToast(callId));
        continue;
      }
      const words = heldWords(entry.call);
      toast.info(words.status, {
        id: holdToast(callId),
        description: words.note,
        duration: entry.until === null ? Number.POSITIVE_INFINITY : Math.max(0, entry.until - Date.now()) + 400,
        action: {
          label: say("assistant.undo"),
          onClick: () => {
            release(callId);
            toast.info(words.kept);
          },
        },
      });
    }
  }, [holding, open, release]);
}

/** A held change is made when the page is hidden, and sent through the staff API when its conversation goes away. */
function useHoldFlush(
  holding: RefObject<Holding>,
  commitAll: () => void,
  sendDirectly: (callId: string, notify: boolean) => Promise<void>,
) {
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") commitAll();
    };
    // When the conversation itself goes away (the page, a new chat, another venue) there is no chat left to carry
    // the approval, so the change the person applied is sent through the staff API instead.
    const sendAll = (notify: boolean) => Promise.all([...holding.current.keys()].map((callId) => sendDirectly(callId, notify))).then(() => undefined);
    // The browser may keep the page and show it again: the cards then say what became of each change.
    const onPageHide = () => void sendAll(false);
    // Signing out ends the session the change needs, so it is sent first, while the person may still send it.
    const stopWaitingForSignOut = onBeforeSignOut(() => sendAll(true));
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      stopWaitingForSignOut();
      void sendAll(true);
    };
  }, [holding, commitAll, sendDirectly]);
}

/** The held changes, and the way to let one go. */
function useHolding(holding: RefObject<Holding>) {
  const [held, setHeld] = useState<string[]>([]);
  const letGo = useCallback(
    (callId: string): ToolCall | undefined => {
      const entry = holding.current.get(callId);
      if (!entry) return undefined;
      if (entry.timer) clearTimeout(entry.timer);
      holding.current.delete(callId);
      toast.dismiss(holdToast(callId));
      setHeld((ids) => ids.filter((id) => id !== callId));
      return entry.call;
    },
    [holding],
  );
  return { held, setHeld, letGo };
}

type LetGo = ReturnType<typeof useHolding>["letGo"];

/**
 * Make a held change through the staff API. Its answer goes into the conversation, as if the server had run the
 * call; `notify` says it on the screen instead, for when the conversation is going away.
 */
function useSendDirectly(venueId: string, letGo: LetGo, latest: RefObject<LatestChat>, refs: ChatRefs) {
  const queryClient = useQueryClient();
  // The held changes that were sent through the staff API, and those of them whose answer the model has not been sent.
  const [sentHere, setSentHere] = useState<string[]>([]);
  const { toTell, gone } = refs;
  const sendDirectly = useCallback(
    async (callId: string, notify: boolean) => {
      const call = letGo(callId);
      if (!call) return;
      toTell.current.add(callId);
      setSentHere((ids) => [...ids, callId]);
      const output = await sendFinalChange(venueId, call, (id) => queryClient.getQueryData<Reservation>(["reservation", venueId, id]));
      if (notify) {
        const { ok, words } = sentWords({ ...call, output });
        if (ok) toast.success(words);
        else toast.error(words);
        void refreshVenueData(queryClient, venueId);
      }
      if (!gone.current) void latest.current.answer({ tool: call.name, toolCallId: callId, output });
    },
    [letGo, queryClient, venueId, latest, toTell, gone],
  );
  return { sentHere, sendDirectly };
}

/**
 * The window closed: the change is made now, as its card said. The chat carries the approval, except while another
 * change of the step still waits for the person: its request would not leave before that one is decided.
 */
function useCommit(
  holding: RefObject<Holding>,
  letGo: LetGo,
  sendDirectly: (callId: string, notify: boolean) => Promise<void>,
  latest: RefObject<LatestChat>,
) {
  const commit = useCallback(
    (callId: string) => {
      const waits = changesOf(latest.current.messages).some((call) => call.id !== callId && changePhase(call) === "pending");
      if (waits) {
        void sendDirectly(callId, false);
        return;
      }
      const call = letGo(callId);
      if (call?.approvalId) void latest.current.respond({ id: call.approvalId, approved: true });
    },
    [letGo, sendDirectly, latest],
  );
  const commitAll = useCallback(() => {
    for (const callId of [...holding.current.keys()]) commit(callId);
  }, [commit, holding]);
  return { commit, commitAll };
}

/**
 * An approved change with no way back waits here for a few seconds before its approval is sent: Undo in that window costs
 * nothing, because nothing has happened on the server. The same window as a cancel made on the screens.
 */
export function useHeldChanges(venueId: string, open: boolean, latest: RefObject<LatestChat>, refs: ChatRefs) {
  const holding = useRef<Holding>(new Map());
  const { held, setHeld, letGo } = useHolding(holding);
  const { sentHere, sendDirectly } = useSendDirectly(venueId, letGo, latest, refs);
  const { commit, commitAll } = useCommit(holding, letGo, sendDirectly, latest);

  /** Undo on a held change: the card asks for a decision again. */
  const release = useCallback((callId: string) => void letGo(callId), [letGo]);

  const hold = useCallback(
    (call: ToolCall) => {
      const ms = undoWindow();
      // A window of 0 never closes on its own: tests flush it by closing the panel or sending a message.
      holding.current.set(call.id, { call, timer: ms > 0 ? setTimeout(() => commit(call.id), ms) : null, until: ms > 0 ? Date.now() + ms : null });
      setHeld((ids) => [...ids, call.id]);
    },
    [commit, setHeld],
  );

  const decide = useCallback(
    (calls: ToolCall[], approved: boolean) => {
      for (const call of calls) {
        if (!call.approvalId) continue;
        if (!approved || !isFinal(changeKind(call))) void latest.current.respond({ id: call.approvalId, approved });
        else if (!holding.current.has(call.id)) hold(call);
      }
    },
    [hold, latest],
  );

  useHoldNotices(holding, open, release);
  useHoldFlush(holding, commitAll, sendDirectly);
  return { held, sentHere, holding, letGo, release, decide };
}
