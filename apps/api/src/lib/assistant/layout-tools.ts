import { tool } from "ai";
import { z } from "zod";
import type { LayoutsView } from "../layouts";
import { APPROVED, date, removeInput, saveInput, switchInput, TABLES_BY, takeBackInput, time } from "./layout-inputs";
import type { LayoutProposals } from "./layout-proposals";
import { record } from "./views";

export function layoutTools(layouts: LayoutProposals) {
  /** The app keeps the whole answer for its card. The model gets it in words. */
  const toModelOutput = async ({ output }: { output: unknown }) => {
    const { ok, view, undone, already } = record(output);
    if (ok !== true || !view) return { type: "json" as const, value: output as never };
    // What the answer says is then no longer true, and only getLayouts knows what is.
    if (undone) return { type: "json" as const, value: { ok, undone: true, message: "Taken back by the person. getLayouts says how the layouts are now." } };
    const room = await layouts.readTables();
    // A change waits for the person before it runs, so one that has a result is no longer waiting.
    const said = { ok, applied: true, message: "The person approved this and it is in place.", ...(already ? { already } : {}), ...layouts.describe(view as LayoutsView, room.ok ? room.tables : []) };
    return { type: "json" as const, value: JSON.parse(JSON.stringify(said)) as never };
  };

  return {
    getLayouts: tool({
      description:
        "The floor layouts: which one is on now, or at a date and time, why and until when; every layout with what it changes of the normal floor plan (closed, joined, extra and moved tables); when each is on by itself, where the first in the list that applies wins; what is planned; and the booked parties to come that need another table because of it. A table that a layout closes cannot be booked or suggested while it is on. Read it before any change of the layouts.",
      inputSchema: z
        .object({ date: date.optional(), time: time.optional() })
        .refine((input) => input.time === undefined || input.date !== undefined, "Send the `date` with a `time`. Without both it is now"),
      execute: async ({ date, time }) => {
        const [now, room] = await Promise.all([layouts.read(time === undefined ? {} : { date, time }), layouts.readTables()]);
        if (!now.ok) return now;
        if (!room.ok) return room;
        const { on, ...said } = layouts.describe(now.view, room.tables);
        // Which one is on can change within a day, so a date alone does not say it.
        if (date !== undefined && time === undefined) return { ok: true as const, on: "Send a `time` too to know which is on then", ...said };
        return { ok: true as const, on, ...said };
      },
    }),

    switchLayout: tool({
      description: `Change the room for a time: use a layout or the normal floor plan, or close, open, join, separate, add or move tables just for then, or both. Use it whenever tables cannot be used, or are set up differently, now or on a date. While it is on, closed tables take no reservations and no suggestion uses them. Moving parties away does not close a table; this does. Fill in what the person leaves open: spoken of now or today, it starts now and lasts the rest of today; prefer a layout they already have; when you choose tables, choose those that leave the fewest booked parties without theirs. Only one change of the layouts can wait for the person at a time, so put it all in one call. Booked parties keep their reservation, and the answer lists under needTable those that need another table: offer to find them one with the seating plan of that day. ${TABLES_BY} ${APPROVED}`,
      inputSchema: switchInput,
      execute: (input, { toolCallId }) => layouts.run("switchLayout", input, toolCallId),
      toModelOutput,
    }),

    saveLayout: tool({
      description: `Create a layout to use again, or change one: its name, what it does with the tables, and when it is on by itself. Send only what changes: the table changes are added to what the layout already does. To use a layout now or on a date, use switchLayout. ${TABLES_BY} ${APPROVED}`,
      inputSchema: saveInput,
      execute: (input, { toolCallId }) => layouts.run("saveLayout", input, toolCallId),
      toModelOutput,
    }),

    removeLayout: tool({
      description: `Delete a layout, with its schedules and any plan to use it. To stop using it for now, use takeBackLayout or switchLayout. ${APPROVED}`,
      inputSchema: removeInput,
      execute: (input, { toolCallId }) => layouts.run("removeLayout", input, toolCallId),
      toModelOutput,
    }),

    takeBackLayout: tool({
      description: `End what someone chose for now, so that what would be on without it comes back; drop something planned; or undo the last change of the layouts. ${APPROVED}`,
      inputSchema: takeBackInput,
      execute: (input, { toolCallId }) => layouts.run("takeBackLayout", input, toolCallId),
      toModelOutput,
    }),
  };
}
