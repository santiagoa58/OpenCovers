import { createContext, useContext } from "react";
import type { Reservation } from "@/lib/api";
import type { ToolCall } from "./changes";

/** What the cards of one conversation share: the venue, and how a decision reaches the chat. */
export interface AssistantSession {
  venueId: string;
  /** Today's date on the venue's clock. */
  today: string;
  /** Each reservation as it was when its change was shown: the "before" of the preview and what Undo restores. */
  before: Record<string, Reservation>;
  remember: (callId: string, reservation: Reservation) => void;
  /**
   * Apply or dismiss. An approved cancellation is not sent at once: it is held for a few seconds (`held`), because
   * the engine cannot take a cancellation back.
   */
  decide: (calls: ToolCall[], approved: boolean) => void;
  /** The cancellations the person applied that have not been sent yet, by call id. */
  held: string[];
  /** Undo on a held cancellation: nothing was sent, and the change waits for a decision again. */
  release: (callId: string) => void;
  markUndone: (callId: string) => void;
  /** Send the conversation again, for an approved change whose request did not finish. */
  retry: () => void;
  /** A request is on its way or an answer is arriving. */
  working: boolean;
  /** How many changes still wait for the person (a held cancellation is decided, so it is not counted). */
  undecided: number;
}

export const AssistantSessionContext = createContext<AssistantSession | null>(null);

export function useAssistantSession(): AssistantSession {
  const session = useContext(AssistantSessionContext);
  if (!session) throw new Error("AssistantSessionContext is missing");
  return session;
}
