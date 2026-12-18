import { tool } from "ai";
import { z } from "zod";
import { seatingRulesTools } from "./seating-rules-tools";

/**
 * The assistant's tools for the seating plan (ADR-0031). The plan is a draft on the person's device, so the staff app
 * runs these and the server only declares them: they have no `execute`, and the stream ends with the call until the
 * app sends its result. They change the draft and nothing else, each as one step the person can undo, so they do not
 * wait for approval. There is no tool that applies a plan: only the person does that.
 */

/** The most parties one list may hold: what a model can report in one answer (`MAX_ANSWER_TOKENS`). */
export const MAX_LIST_ROWS = 200;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const planDay = date.describe("The day of the plan. It has to be the one open on the screen, so a call never lands on another day");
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
        note: z
          .string()
          .max(500)
          .optional()
          .describe("Every other word and number of the line besides the name, the guests, the time, the tables and the stay, word for word"),
        unsure: z
          .array(z.enum(["name", "guests", "time", "tableNames", "stayMinutes", "note"]))
          .optional()
          .describe("The fields you could not read with confidence"),
      }),
    )
    .max(MAX_LIST_ROWS),
  date: date.optional().describe("The day the list itself states, as YYYY-MM-DD. Leave it out when it states none"),
  stayMinutes: stayMinutes
    .optional()
    .describe("How long every party stays, only when the list or the person says it for all of them, such as \"each party stays an hour\""),
  skipped: z.array(z.string()).optional().describe("Every other line, as written: headings, totals, remarks"),
});
export type GuestList = z.infer<typeof guestListSchema>;

export const planTools = {
  openSeatingPlan: tool({
    description:
      "Open the seating plan of one day on the person's screen: a worksheet where parties can be moved and added freely and nothing is real until the person saves it there, with the button at the bottom of that screen; you cannot save it, so never say its changes are made. The plan tools run at once, without a card. Answers with the state of the plan. Call it before the other plan tools unless the plan of that day is already open.",
    inputSchema: z.object({ date }),
  }),
  readSeatingPlan: tool({
    description: "Every party of the open seating plan, with its time, guests, tables and stay, the seating rules in force, and what does not fit yet with the ways out.",
    inputSchema: z.object({ date: planDay }),
  }),
  // TODO(assistant): no operation seats named parties together or takes a joined party apart. The only route is setSeatingRules plus a
  // table search, which cannot join kept-apart parties or parties with different times. Also one refused item fails the whole call
  // without saying which item, so the model cannot fix one line. Add join/split operations and name the refused item.
  editSeatingPlan: tool({
    description:
      "Change the open seating plan: add parties, change parties, or take out parties that the plan itself added. One call is one step the person can undo, so put changes that belong together in one call. It changes the plan only, never a reservation. A party already on the day with the same name, time and guests is not added twice, so asking again is safe. A guest agreed to their time: change it only when the person asked for it or the plan's rules allow it (`rules.otherTimes`). Answers with what still does not fit, with the ways out, and with the parties the call joined or whose time it changed.",
    inputSchema: z.object({
      date: planDay,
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
            another: z.boolean().optional().describe("True for a second party with the same name, time and guests as one already on the day"),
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
      remove: z.array(partyId).max(MAX_LIST_ROWS).optional().describe("Parties to take out of the plan: ones the plan added, and ones marked `noLongerThisDay`. Not for other booked reservations"),
    }),
  }),
  suggestSeatingPlan: tool({
    description:
      "Let the restaurant's own calculation choose tables for the open plan and put them in the plan as one step. It moves as few parties as it can and leaves seated parties and parties kept at their table where they are. It changes tables only: it seats parties together only as the plan's rules allow and never changes a time. Answers with who moved, who it joined, what still does not fit, and the options left, which only the person chooses.",
    inputSchema: z.object({
      date: planDay,
      seatFirst: z
        .enum(["biggest_groups", "most_guests", "most_parties"])
        .optional()
        .describe("Who gets a table when not everyone fits. Leave it out to keep what the person chose on the worksheet"),
    }),
  }),
  reportGuestList: tool({
    description:
      "Hand over a list of parties to add, from an attached file or typed in any form. The app shows them to the person to check and correct, and only then adds them to the seating plan and looks for their tables. The answer comes once the person is done: how many were added and where the plan stands. For the parties of the files the person attached, set fromAttachments and send no rows: the app takes them as they were read. For a typed list, send every party in rows, as the list says it: never fill in, guess or add a party.",
    inputSchema: guestListSchema.extend({
      rows: guestListSchema.shape.rows.optional(),
      fromAttachments: z.boolean().optional().describe("True: the parties are those read from the files of the person's latest message with files"),
      forDate: date.optional().describe("The day the person asked for in their own words. Leave it out when they named none"),
    }),
  }),
  discardSeatingPlan: tool({
    description:
      "Throw away the unsaved changes of the seating plans of a range of days in one call; with no days, of every day. Only when the person asks to delete, clear or start a plan over. It touches no saved reservation: those are cancelled with the reservation tools. Answers with the days whose changes were thrown away.",
    inputSchema: z.object({ dateFrom: date.optional().describe("First day"), dateTo: date.optional().describe("Last day, inclusive") }),
  }),
  ...seatingRulesTools,
};

export const PLAN_TOOLS = Object.keys(planTools) as (keyof typeof planTools)[];

/** Where the person can be taken. A name the app knows as a screen, or as a part of Settings (`settings-section.ts`). */
export const SCREENS = [
  "floor", "agenda", "plan", "availability", "waitlist", "team",
  "tables", "services", "floor_layout", "venue", "appearance", "online", "email", "profile", "outside", "developers",
] as const;

/** Run by the staff app, like the plan's tools: it shows a screen and changes nothing. */
export const openScreen = tool({
  description:
    "Take the person to a screen of the app. Use it when they ask to see something, and for what only they can do there: guests' phone numbers and emails, invitations, API keys, the email account, drawing the floor plan, colors and language. floor: the live floor plan. agenda: the reservations of a day. plan: the days with reservations to plan, or one day's seating plan with a date. availability: free times. waitlist. team: members and invitations. The rest are parts of Settings. tables and services (opening hours): the lists. floor_layout: drawing the room. venue: closed dates and booking rules. appearance: colors, language and time format of this device. online: the booking page, its link and its look. email: emails to guests. profile: the public profile. outside: booking sites and AI agents. developers: API keys.",
  inputSchema: z.object({ screen: z.enum(SCREENS), date: date.optional().describe("The day to show, on the screens of a day and on plan") }),
});

/** The tools the staff app runs on the person's device, without approval. */
export const APP_TOOLS = [...PLAN_TOOLS, "openScreen"] as const;
