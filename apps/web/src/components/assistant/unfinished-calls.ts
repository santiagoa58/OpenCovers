import type { UIMessage } from "ai";
import { OUTCOME_UNKNOWN } from "./changes";
import { MOVED_ON, rewriteCalls } from "./chat-turns";

/** What the model is told of a call that was still running, or waiting for the person, when the page closed. Not shown. */
export const INTERRUPTED = "The page was closed before this was done. It was not applied."; // i18n-ok

type Calls = Parameters<typeof rewriteCalls>[1];

/** What a change left undecided becomes when the person writes instead: one they approved is not called dismissed. */
const settleCall: Calls = (part) => {
  if (part.state === "approval-responded" && part.approval.approved) return { ...part, state: "output-error", errorText: OUTCOME_UNKNOWN };
  return part.state === "approval-requested" || part.state === "approval-responded"
    ? { ...part, state: "output-denied", approval: { ...part.approval, approved: false, reason: MOVED_ON } }
    : null;
};

export const settleUndecided = (messages: UIMessage[]): UIMessage[] => rewriteCalls(messages, settleCall);

/**
 * What a call that was not finished when the conversation was last kept becomes. One that was running here or there
 * ended without an answer. One that waited for the person is dismissed, never left to be applied later, from a screen
 * that no longer shows what it would have changed.
 */
const endCall: Calls = (part) => {
  if (part.state === "input-streaming" || part.state === "input-available") return { ...part, state: "output-error", errorText: INTERRUPTED };
  if (part.state === "approval-requested") return { ...part, state: "output-denied", approval: { ...part.approval, approved: false, reason: INTERRUPTED } };
  return settleCall(part);
};

export const endUnfinished = (messages: UIMessage[]): UIMessage[] => rewriteCalls(messages, endCall);
