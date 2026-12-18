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
  // TODO(assistant): every call searches the whole day again, and the description does not say what a change of who may share does to
  // parties already joined (saving replaces their reservations). Say so in the description.
  setSeatingRules: tool({
    description:
      "Record the person's instructions for seating the open plan, then find tables again with them as one step the person can undo, and answer like suggestSeatingPlan. " +
      "The instructions stay with that day's plan, saved or not, until it is thrown away, and every answer of the plan's tools shows those in force (`rules`): follow them without asking again. " +
      "Only what the person said goes in, never a choice of yours: a value replaces the plan's, null takes it back, a field left out keeps it. Parties of the plan are named by their partyId from the plan's tools. " +
      "Without an instruction every party keeps a table of its own and its time. Parties allowed to sit together that arrive at the same time may be seated at one table and then become one party (one reservation with everyone's guests, named after all of them), booked parties too: saving the plan replaces their reservations with it. Two parties kept apart are never joined. Tables are never joined and visits never shortened by this tool.",
    inputSchema: z.object({
      date: date.describe("The day of the plan. It has to be the one open on the screen"),
      shareUpTo: z
        .union([z.number().int().min(1).max(1000), z.literal("any"), z.null()])
        .optional()
        .describe("Parties of at most this many guests may be seated together: 1 is people coming alone, \"any\" is every party, null is nobody"),
      firstFrom: z.number().int().min(2).max(1000).optional().describe("Parties of this many guests or more get tables before smaller ones"),
      otherTimes: z
        .union([z.enum(["any", "later"]), z.null()])
        .optional()
        .describe("Whether arrival times may change to seat the day: any, earlier or later; later, only after the party's own; null, only when the person asks for a party"),
      mayShare: z
        .array(z.array(partyId).min(2).max(200))
        .max(200)
        .optional()
        .describe("Groups of parties that may be seated together, whatever their size. Each group is added to those the plan has, and replaces keeping two of it apart"),
      keepApart: z.array(pair).max(200).optional().describe("Pairs of parties that must never sit at one table. Added to those the plan has, and replaces letting the two sit together"),
      forget: z.array(pair).max(200).optional().describe("Pairs whose earlier instruction, to sit together or apart, no longer holds"),
    }),
  }),
};
