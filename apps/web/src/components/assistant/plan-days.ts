import type { UIMessage } from "ai";
import { toToolCall } from "./changes";
import { isPlanTool } from "./plan-tools";

/** The days whose seating plan a message worked on, as the plan's tools answered them. */
function planDaysOf(message: UIMessage): string[] {
  const days = message.parts.flatMap((part) => {
    const call = toToolCall(part);
    const date = call && isPlanTool(call.name) && call.output?.ok === true ? call.output.date : undefined;
    return typeof date === "string" ? [date] : [];
  });
  return [...new Set(days)];
}

/** For each message, the days it is the last to have worked on: a plan is shown once, where the work on it ends. */
export function planDaysByMessage(messages: UIMessage[]): Map<string, string[]> {
  const last = new Map<string, string>();
  for (const message of messages) for (const day of planDaysOf(message)) last.set(day, message.id);
  const shown = new Map<string, string[]>();
  for (const [day, id] of last) shown.set(id, [...(shown.get(id) ?? []), day]);
  return shown;
}
