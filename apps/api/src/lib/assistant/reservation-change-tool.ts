import { tool } from "ai";
import { z } from "zod";
import { checkDay, makeChange, type Refusal, workOut } from "./reservation-changes";
import { createToolEnv } from "./tool-env";
import { MAX_ROWS, partySize, reservationId, time } from "./tool-inputs";
import type { VenueApi } from "./venue-api";

const partyChange = z
  .object({
    reservationId,
    time: time.optional().describe("New arrival time"),
    partySize: partySize.optional().describe("New number of guests"),
    stayMinutes: z.number().int().min(15).max(480).optional().describe("New visit length in minutes, from arrival"),
    area: z.string().trim().max(100).optional().describe("The area to seat the party in, as listTables names it. An empty text: any area"),
    tables: z
      .array(z.string().min(1).max(100))
      .min(1)
      .max(20)
      .optional()
      .describe("Only when the person chose the tables: their names. Left out, the restaurant picks one free table that fits"),
  })
  .refine((change) => Object.keys(change).some((key) => key !== "reservationId"), { message: "Send at least one thing to change" });

export const changeReservationsInput = z.object({
  changes: z
    .array(partyChange)
    .min(1)
    .max(MAX_ROWS)
    .refine((changes) => new Set(changes.map((change) => change.reservationId)).size === changes.length, { message: "One entry per reservation" }),
});

export const CHANGE_RESERVATIONS = "changeReservations";

/**
 * The tool that changes when and where parties sit: one party or many, as one change the person approves once. Worked
 * out before the person is asked, so a change that cannot be made is answered at once with the reason and the ways
 * out, and never becomes a card.
 */
export function reservationChanges({ api, today, approved = new Set() }: { api: VenueApi; today: string; approved?: ReadonlySet<string> }) {
  const env = createToolEnv({ api, today });
  const refused = new Map<string, Refusal>();
  const parse = (input: unknown) => changeReservationsInput.safeParse(input);
  return {
    tool: tool({
      description:
        "Change the time, party size, visit length, area or tables of one or more reservations of one day, as one change the person approves once. All of it is applied together or none of it. A party whose tables no longer suit it (taken at the new time, too small, in another area) gets one free table that fits; every other party stays where it is. Use it for every such change, of one party or of many, such as moving a group of parties to another time. Before the person is asked, the answer says if a party cannot be placed, why, and the ways out with what each would change; nothing is proposed then.",
      inputSchema: changeReservationsInput,
      execute: async (input, { toolCallId }) => refused.get(toolCallId) ?? makeChange(env, input.changes, toolCallId),
    }),
    /** Whether a call cannot become a card: it is answered at once with why, and writes nothing. */
    async refuses({ toolName, toolCallId, input }: { toolName: string; toolCallId: string; input: unknown }): Promise<boolean> {
      if (toolName !== CHANGE_RESERVATIONS) return false;
      const parsed = parse(input);
      if (!parsed.success) return false;
      const worked = await workOut(env, parsed.data.changes);
      // An approval sent again finds its change made: running it says so, and writes nothing.
      if (worked.ok || (worked.code === "nothing_changes" && approved.has(toolCallId))) return false;
      refused.set(toolCallId, worked);
      return true;
    },
    /** What the card shows: the change worked out again against the day as it is now. */
    async preview(input: unknown) {
      const parsed = parse(input);
      return parsed.success ? workOut(env, parsed.data.changes) : undefined;
    },
  };
}
export type ReservationChanges = ReturnType<typeof reservationChanges>;

/** The saved reservations of a day, checked as the seating plan checks them: what is wrong, why, and the ways out. */
export function checkDayTool({ api, today }: { api: VenueApi; today: string }) {
  const env = createToolEnv({ api, today });
  return tool({
    description:
      "Check the saved reservations of one day the way the seating plan does: how many parties and guests, how many have no table, and each problem (a party without a table, at a table that is taken, too small or not offered then, or at a time that cannot be booked) with the parties it is about, why, and the ways out. Narrow it to a stretch of the day with fromTime and toTime. It reads; it changes nothing.",
    inputSchema: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The day, YYYY-MM-DD"),
      fromTime: time.optional().describe("Only problems of parties arriving at or after this time"),
      toTime: time.optional().describe("Only problems of parties arriving at or before this time"),
    }),
    execute: (input) => checkDay(env, input.date, input.fromTime, input.toTime),
  });
}
