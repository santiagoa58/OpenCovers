import { useCallback, useEffect, useState, type RefObject } from "react";
import { changePhase, changesOf, type ToolCall } from "./changes";
import type { AssistantSubmission } from "./assistant-draft";
import { settleUndecided } from "./unfinished-calls";
import type { AssistantChat, LatestChat } from "./use-assistant-chat";

interface Waiting {
  /** Whether something is on its way, or waits for the person, or for its window to close. */
  idle: boolean;
  pending: ToolCall[];
  holdsAny: () => boolean;
  letGo: (callId: string) => ToolCall | undefined;
  latest: RefObject<LatestChat>;
}

/**
 * Send what the person wrote. Changes left undecided are dismissed for them, never applied behind a new request. One
 * they approved whose answer never came may be in place, so it is not called dismissed. One they approved while others
 * of its step were still undecided is applied first, and the message follows the answer to it.
 */
export function useSending(chat: AssistantChat, waiting: Waiting) {
  const { sendMessage, setMessages, clearError, error } = chat;
  const { idle, pending, holdsAny, letGo, latest } = waiting;
  const sendNow = useCallback(
    (value: AssistantSubmission) => {
      setMessages(settleUndecided);
      void sendMessage(value);
    },
    [setMessages, sendMessage],
  );

  // A message written while a change was held waits here: the change the person applied goes first,
  // and the message follows the answer to it.
  const [outbox, setOutbox] = useState<AssistantSubmission | null>(null);
  useEffect(() => {
    if (outbox === null || !idle || error) return;
    setOutbox(null);
    sendNow(outbox);
  }, [outbox, idle, error, sendNow]);

  const send = (value: AssistantSubmission) => {
    if (outbox !== null) return;
    clearError();
    // A change approved that waits for the rest of its step to be decided. One whose answer was lost waits for nothing.
    const approved = pending.length > 0 && changesOf(chat.messages).some((call) => changePhase(call) === "queued");
    if (!holdsAny() && !approved) {
      sendNow(value);
      return;
    }
    setOutbox(value);
    // The rest of that step is dismissed, as a new message always does, so the step can be answered by the chat.
    for (const call of pending) {
      const approved = letGo(call.id) !== undefined;
      if (call.approvalId) void latest.current.respond({ id: call.approvalId, approved });
    }
  };
  const retry = useCallback(() => {
    clearError();
    void sendMessage();
  }, [clearError, sendMessage]);
  return { send, outbox, retry };
}
