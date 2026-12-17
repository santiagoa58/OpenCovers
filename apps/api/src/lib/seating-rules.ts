import { z } from "zod";
import { NO_CHANGES, type LayoutRoom } from "./layout-room";
import type { SeatingRules } from "./seating-share";
import { PLAN_PARTIES, planClientId } from "./seating-plan";
import { type Box, standTogether } from "./table-places";

/** A party of the plan: a stored reservation by id, or one the plan adds by its client id. */
const partyRef = z.union([z.strictObject({ id: z.string().min(1) }), z.strictObject({ clientId: planClientId })]);

/** The most guests a may-share instruction by size names. Anything this large is "anyone". */
export const SHARE_ANY = 1000;

/**
 * The person's seating instructions for the day of a plan (ADR-0035). They live in the plan, on the person's device,
 * and come with every check of it; the engine stores none of them.
 */
export const seatingRulesSchema = z.strictObject({
  /** Parties of at most this many guests may be seated together, as one party: 1 is people coming alone, "any" anyone. */
  shareUpTo: z.union([z.number().int().min(1).max(SHARE_ANY), z.literal("any")]).optional(),
  /** Named sets of parties that may be seated together, as one party. */
  shareSets: z.array(z.array(partyRef).min(2).max(PLAN_PARTIES)).max(PLAN_PARTIES).optional(),
  /** Pairs never at one table, and preferably not at neighbouring ones. */
  keepApart: z.array(z.tuple([partyRef, partyRef])).max(PLAN_PARTIES).optional(),
  /** Parties of this many guests or more get tables first when there are not enough. */
  firstFrom: z.number().int().min(2).max(SHARE_ANY).default(3),
  /** The other arrival times a way out may offer a party: `later` only times after its own. Left out, earlier or later. */
  otherTimes: z.enum(["any", "later"]).optional(),
});
export type SeatingRulesInput = z.infer<typeof seatingRulesSchema>;

export const refKey = (ref: z.infer<typeof partyRef>) => ("id" in ref ? ref.id : ref.clientId);
const pairKey = (a: string, b: string) => (a < b ? `${a}\0${b}` : `${b}\0${a}`);

/** Whether two tables stand next to each other on the floor, as joining sees it. */
function neighbourTest(layout: LayoutRoom): (a: string, b: string) => boolean {
  const units = layout.unitsWith(NO_CHANGES);
  const boxes = new Map(units.map((unit) => [unit.id, unit.boxes ?? []] as const));
  const room: Box[] = units.flatMap((unit) => unit.boxes ?? []);
  return (a, b) => {
    const [one, other] = [boxes.get(a) ?? [], boxes.get(b) ?? []];
    // A table that was never placed stands nowhere in particular: it is nobody's neighbour.
    return one.some((x) => other.some((y) => standTogether(x, y, room)));
  };
}

/**
 * The instructions as the suggestion asks them. `sizes` holds the parties that may be joined at all (those the plan
 * adds and nobody is told about), by size: nobody else ever sits with another party.
 */
export function seatingRulesFor(input: SeatingRulesInput, sizes: Map<string, number>, layout: LayoutRoom): SeatingRules {
  const { shareUpTo } = input;
  const bySize = (ref: string) => shareUpTo === "any" || (shareUpTo !== undefined && (sizes.get(ref) ?? Number.POSITIVE_INFINITY) <= shareUpTo);
  // Circle 0 is the parties of a size the person lets share; circle i + 1 is the named set i.
  const sets = new Map<string, number[]>();
  for (const [i, set] of (input.shareSets ?? []).entries()) {
    for (const ref of set) sets.set(refKey(ref), [...(sets.get(refKey(ref)) ?? []), i + 1]);
  }
  const apart = new Set((input.keepApart ?? []).map(([a, b]) => pairKey(refKey(a), refKey(b))));
  return {
    circles: (ref) => (sizes.has(ref) ? [...(bySize(ref) ? [0] : []), ...new Set(sets.get(ref) ?? [])] : []),
    apart: (a, b) => apart.has(pairKey(a, b)),
    neighbours: neighbourTest(layout),
    firstFrom: input.firstFrom,
  };
}

/** Whether the instructions let anyone share a table at all. */
export const sharesAny = (input: SeatingRulesInput) => input.shareUpTo !== undefined || (input.shareSets?.length ?? 0) > 0;
