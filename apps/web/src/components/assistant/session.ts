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
  decide: (calls: ToolCall[], approved: boolean) => void;
  markUndone: (callId: string) => void;
  /** Send the conversation again, for an approved change whose request did not finish. */
  retry: () => void;
  /** A request is on its way or an answer is arriving. */
  working: boolean;
  /** How many changes still wait for the person. */
  undecided: number;
}

export const AssistantSessionContext = createContext<AssistantSession | null>(null);

export function useAssistantSession(): AssistantSession {
  const session = useContext(AssistantSessionContext);
  if (!session) throw new Error("AssistantSessionContext is missing");
  return session;
}
