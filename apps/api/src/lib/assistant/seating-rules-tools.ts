import { tool } from "ai";
import { z } from "zod";

/**
 * The person's seating instructions for the open plan (ADR-0035): who may be seated together, who goes first, and who
 * never sits with whom. Like the other plan tools the staff app runs it on the draft of the person's device, as
 * one step they can undo; it then finds tables again with the instructions, the way the worksheet does.
 */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const partyId = z.string().min(1).max(100);
const pair = z.tuple([partyId, partyId]);

export const seatingRulesTools = {
  setSeatingRules: tool({
    description:
      "Record the person's instructions for seating the open plan, which stay with that day's plan until it is thrown away, then find tables again with them as one step the person can undo, and answer like suggestSeatingPlan, with who still has no table, why, and the options left with what each would do. " +
      "Parties of the plan are named by their partyId from the plan's tools. Only what the person said goes in: a field left out keeps what the plan has. " +
      "Unless the person allows it, each party gets a table of its own. Parties allowed to sit together that the plan adds and that arrive at the same time may be seated at one table, and then become one party (one reservation with everyone's guests, named after all of them); a booked party, one with a contact, or two kept apart are never joined. Tables are never joined and visits never shortened by this tool.",
    inputSchema: z.object({
      date: date.describe("The day of the plan. It has to be the one open on the screen"),
      shareUpTo: z
        .union([z.number().int().min(1).max(1000), z.literal("any"), z.null()])
        .optional()
        .describe("Parties of at most this many guests may be seated together: 1 is people coming alone, \"any\" is every party, null is nobody"),
      firstFrom: z.number().int().min(2).max(1000).optional().describe("Parties of this many guests or more get tables before smaller ones"),
      otherTimes: z
        .enum(["any", "later"])
        .optional()
        .describe("Which other arrival times the ways out may offer a party: any, or only later than its own"),
      mayShare: z
        .array(z.array(partyId).min(2).max(200))
        .max(200)
        .optional()
        .describe("Groups of parties that may be seated together, whatever their size. Each group is added to those the plan has"),
      keepApart: z.array(pair).max(200).optional().describe("Pairs of parties that must never sit at one table. Added to those the plan has"),
      forget: z.array(pair).max(200).optional().describe("Pairs whose earlier instruction, to sit together or apart, no longer holds"),
    }),
  }),
};
