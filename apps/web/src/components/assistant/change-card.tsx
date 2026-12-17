import { Holding } from "./change-holding";
import { Outcome } from "./change-outcome";
import { Preview } from "./change-preview";
import { changePhase, isLayout, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/**
 * One change the assistant proposes. While it waits for the person it is a card with the two buttons, and nothing
 * else in the conversation has those. Once decided it is a record that only reads: a worded, coloured status and,
 * while the engine can still take the change back, Undo.
 */
export function ChangeCard({ call }: { call: ToolCall }) {
  const { held, sentHere } = useAssistantSession();
  const phase = changePhase(call);
  if (phase === "draft") return null;
  // A change of the layouts or of reservations that cannot be done is answered at once, for the assistant to put
  // right: nobody was asked.
  if ((isLayout(call) || call.name === "changeReservations") && !call.approvalId) return null;
  if (phase !== "pending" || sentHere.includes(call.id)) return <Outcome call={call} />;
  return held.includes(call.id) ? <Holding call={call} /> : <Preview call={call} />;
}
