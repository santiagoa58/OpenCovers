import { createContext, useContext } from "react";
import type { Reservation, Role } from "@/lib/api";
import type { ToolCall } from "./changes";

/** What the cards of one conversation share: the venue, and how a decision reaches the chat. */
export interface AssistantSession {
  venueId: string;
  role: Role;
  /** Today's date on the venue's clock. */
  today: string;
  /** Each reservation as it was when its change was shown: the "before" of the preview and what Undo restores. */
  before: Record<string, Reservation>;
  remember: (callId: string, reservation: Reservation) => void;
  /**
   * Apply or dismiss. An approved change with no way back (`isFinal`) is not sent at once: it is held for a few
   * seconds (`held`).
   */
  decide: (calls: ToolCall[], approved: boolean) => void;
  /** The changes with no way back the person applied that have not been sent yet, by call id. */
  held: string[];
  /** Undo on a held change: nothing was sent, and the change waits for a decision again. */
  release: (callId: string) => void;
  /** The held changes that went through the staff API and not the chat, by call id. */
  sentHere: string[];
  /** Whether the card of each change has shown all it has to show, and found something to apply. */
  ready: Record<string, boolean>;
  reportReady: (callId: string, ready: boolean) => void;
  /** The change is taken back: all of it, or only the reservations named. */
  markUndone: (callId: string, only?: string[]) => void;
  /** Say something to the assistant for the person, as if they had written it. */
  ask: (text: string) => void;
  /** Send the conversation again, for an approved change whose request did not finish. */
  retry: () => void;
  /** A request is on its way or an answer is arriving. */
  working: boolean;
  /** How many changes still wait for the person (a held change is decided, so it is not counted). */
  undecided: number;
}

export const AssistantSessionContext = createContext<AssistantSession | null>(null);

export function useAssistantSession(): AssistantSession {
  const session = useContext(AssistantSessionContext);
  if (!session) throw new Error("AssistantSessionContext is missing");
  return session;
}
