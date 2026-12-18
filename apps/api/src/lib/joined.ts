import { z } from "zod";
import { COMMENTARY_MAX_LENGTH } from "./commentary";

/**
 * The parties a seating plan joined into one reservation (ADR-0035): who each was, with the contact each gave, so
 * the plan can take the party apart again after it is saved.
 */
export const joinedSchema = z.strictObject({
  members: z
    .array(
      z.strictObject({
        name: z.string().max(200),
        contact: z.string().max(320).optional(),
        partySize: z.number().int().positive(),
        commentary: z.string().max(COMMENTARY_MAX_LENGTH).optional(),
        // TODO(reservations): a member stores no arrival time, only the joined party's one time. Members who arrived at
        // different times are shown with one time, and taking the party apart cannot restore each member's own time.
        durationMinutes: z.number().int().positive().max(1440).optional(),
      }),
    )
    .min(2),
  /** A person joined them, so a change of the seating instructions leaves them together. */
  byHand: z.literal(true).optional(),
});

export type Joined = z.infer<typeof joinedSchema>;
