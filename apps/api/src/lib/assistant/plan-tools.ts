import { tool } from "ai";
import { z } from "zod";

/**
 * The assistant's tools for the seating plan (ADR-0031). The plan is a draft on the person's device, so the staff app
 * runs these and the server only declares them: they have no `execute`, and the stream ends with the call until the
 * app sends its result. They change the draft and nothing else, each as one step the person can undo, so they do not
 * wait for approval. There is no tool that applies a plan: only the person does that.
 */

/** The most parties one list may hold: what one plan can create (`seatingPlanSchema`). */
export const MAX_LIST_ROWS = 200;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const partyId = z.string().min(1).max(100).describe("The party's id in the plan, from a result of the plan's tools");
const tables = z.array(z.string().min(1).max(100)).max(20).describe("Every table of the party, by name. An empty list takes its table away");
const guests = z.number().int().min(1).max(500);
const stayMinutes = z.number().int().min(15).max(480).describe("How long the party keeps its table");
const keepAtTable = z
  .boolean()
  .describe("True when the person asked for this party to sit at this table, so suggestions leave it there. Leave it out for a table that comes from a fix");

/** What a model read from a list of parties. It has no field for a phone number or an email address, on purpose. */
export const guestListSchema = z.object({
  rows: z
    .array(
      z.object({
        asWritten: z.string().describe("The line as it appears, without any phone number or email address"),
        name: z.string().max(200).describe("Guest or group name. Empty when the line has none"),
        guests: guests.nullable().describe("Number of guests. Null when the line does not say it or it cannot be read"),
        time: time.nullable().describe("Arrival, 24-hour HH:MM. Null when the line does not say it or it cannot be read"),
        tableNames: z.array(z.string().min(1).max(100)).max(20).optional().describe("The tables the line gives the party, as named there"),
        stayMinutes: stayMinutes.optional().describe("Only when the line says how long the party stays"),
        note: z.string().max(500).optional().describe("What the line says for the staff, such as an allergy or an occasion"),
        unsure: z
          .array(z.enum(["name", "guests", "time", "tableNames", "stayMinutes", "note"]))
          .optional()
          .describe("The fields you could not read with confidence"),
      }),
    )
    .max(MAX_LIST_ROWS),
  date: date.optional().describe("The day the list itself states. Leave it out when it states none"),
  skipped: z.array(z.string()).optional().describe("Lines that are not parties, as written"),
});
export type GuestList = z.infer<typeof guestListSchema>;

export const planTools = {
  openSeatingPlan: tool({
    description:
      "Open the seating plan of one day on the person's screen: a worksheet where parties can be moved and added freely and nothing is real until the person applies it. Answers with the state of the plan. Call it before the other plan tools unless the plan of that day is already open.",
    inputSchema: z.object({ date }),
  }),
  readSeatingPlan: tool({
    description: "Every party of the open seating plan, with its time, guests, tables and stay, and what does not fit yet with the ways out.",
    inputSchema: z.object({}),
  }),
  editSeatingPlan: tool({
    description:
      "Change the open seating plan: add parties, change parties, or take out parties that the plan itself added. One call is one step the person can undo, so put changes that belong together in one call. It changes the plan only, never a reservation. Answers with what still does not fit.",
    inputSchema: z.object({
      add: z
        .array(
          z.object({
            name: z.string().trim().max(200),
            guests,
            time,
            tables: tables.optional(),
            stayMinutes: stayMinutes.optional(),
            note: z.string().trim().max(500).optional(),
            keepAtTable: keepAtTable.optional(),
          }),
        )
        .max(MAX_LIST_ROWS)
        .optional(),
      change: z
        .array(
          z.object({
            partyId,
            tables: tables.optional(),
            time: time.optional(),
            guests: guests.optional(),
            stayMinutes: stayMinutes.optional(),
            keepAtTable: keepAtTable.optional(),
          }),
        )
        .max(500)
        .optional(),
      remove: z.array(partyId).max(MAX_LIST_ROWS).optional().describe("Parties the plan added that should leave it again. Not for booked reservations"),
    }),
  }),
  suggestSeatingPlan: tool({
    description:
      "Let the restaurant's own calculation choose tables for the open plan and put them in the plan as one step. It moves as few parties as it can and leaves seated parties and parties kept at their table where they are. Answers with who moved and what still does not fit.",
    inputSchema: z.object({
      seatFirst: z
        .enum(["biggest_groups", "most_guests", "most_parties"])
        .optional()
        .describe("Who gets a table when not everyone fits. Leave it out to keep what the person chose on the worksheet"),
    }),
  }),
  reportGuestList: tool({
    description:
      "Hand over every party you read from a list. The app shows them to the person to check and correct, and only then adds them to the seating plan. Report what the list says: never fill in, guess or add a party it does not show.",
    inputSchema: guestListSchema.extend({
      forDate: date.optional().describe("The day the person asked for in their own words. Leave it out when they named none"),
    }),
  }),
};

export const PLAN_TOOLS = Object.keys(planTools) as (keyof typeof planTools)[];
