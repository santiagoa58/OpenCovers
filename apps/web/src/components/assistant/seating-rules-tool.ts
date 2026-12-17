import type { Suggestion } from "@/components/seating-plan/read-suggestion";
import { pairParties, setRules, unpairParties, type Plan, type PlanRow } from "@/lib/seating-draft";

/** The input of `setSeatingRules`, in the shape the server checked it against (`apps/api/src/lib/assistant/seating-rules-tools.ts`). */
export interface RulesInput {
  date: string;
  shareUpTo?: number | "any" | null;
  firstFrom?: number;
  otherTimes?: "any" | "later";
  mayShare?: string[][];
  keepApart?: [string, string][];
  forget?: [string, string][];
}

/** A party named in the call that the plan does not have. */
export class UnknownParty extends Error {
  constructor(readonly ref: string) {
    super(ref);
  }
}

/** The plan with what the call says, as one step: the sizes first, then what it takes back, then the pairs it adds. */
export function withRules(plan: Plan, input: RulesInput, rows: PlanRow[]): Plan {
  const known = new Set(rows.filter((row) => row.elsewhere !== "gone").map((row) => row.ref));
  const named = [...(input.mayShare ?? []).flat(), ...(input.keepApart ?? []).flat(), ...(input.forget ?? []).flat()];
  const unknown = named.find((ref) => !known.has(ref));
  if (unknown) throw new UnknownParty(unknown);
  let next = setRules(plan, (rules) => {
    const { shareUpTo: _share, firstFrom: _first, otherTimes: _times, ...others } = rules;
    const share = input.shareUpTo === undefined ? rules.shareUpTo : (input.shareUpTo ?? undefined);
    const first = input.firstFrom ?? rules.firstFrom;
    const later = input.otherTimes === undefined ? rules.otherTimes === "later" : input.otherTimes === "later";
    return {
      ...others,
      ...(share === undefined ? {} : { shareUpTo: share }),
      ...(first === undefined ? {} : { firstFrom: first }),
      ...(later ? { otherTimes: "later" as const } : {}),
    };
  });
  for (const [a, b] of input.forget ?? []) next = unpairParties(next, a, b);
  for (const set of input.mayShare ?? []) {
    const unique = [...new Set(set)];
    if (unique.length >= 2) next = setRules(next, (rules) => ({ ...rules, shareSets: [...(rules.shareSets ?? []), unique] }));
  }
  for (const [a, b] of input.keepApart ?? []) if (a !== b) next = pairParties(next, a, b, "apart");
  return next;
}

/** What the suggestion left to decide, for the assistant to tell: who has no table and why, and each option's effect. */
export function leftToDecide(read: Suggestion, name: (ref: string) => string) {
  return {
    seatedTogether: read.sharing,
    withoutTable: read.leftOut.map(({ row, reason }) => ({ partyId: row.ref, name: name(row.ref), guests: row.partySize, time: row.time, reason })),
    options: [
      ...(read.shareOption
        ? [{ option: "seat_small_parties_together", shareUpTo: read.shareOption.upTo, ...effectOf(read.shareOption) }]
        : []),
      ...(read.shorterVisits
        ? [{ option: "shorter_visits_for_new_parties", minutes: read.shorterVisits.minutes, partiesShortened: read.shorterVisits.shortened, stillWithoutTable: read.shorterVisits.unseated }]
        : []),
      ...(read.without.length ? [{ option: "add_tables_from_the_plan" }] : []),
    ],
  };
}

const effectOf = (offer: NonNullable<Suggestion["shareOption"]>) => ({
  partiesSeatedTogether: offer.parties,
  guestsSeatedTogether: offer.guests,
  tablesTheyWouldUse: offer.tables,
  tablesOtherwise: offer.parties,
  stillWithoutTable: offer.unseated,
});
