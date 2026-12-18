import type { Suggestion } from "@/components/seating-plan/read-suggestion";
import { FIRST_FROM, pairParties, setRules, unpairParties, type Plan, type PlanRow, type SeatingRules } from "@/lib/seating-draft";
import { separateShared } from "@/lib/seating-join";

/** The input of `setSeatingRules`, in the shape the server checked it against (`apps/api/src/lib/assistant/seating-rules-tools.ts`). */
export interface RulesInput {
  date: string;
  shareUpTo?: number | "any" | null;
  firstFrom?: number;
  otherTimes?: "any" | "later" | null;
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

function checkKnown(input: RulesInput, rows: PlanRow[]) {
  const known = new Set(rows.filter((row) => row.elsewhere !== "gone").map((row) => row.ref));
  const named = [...(input.mayShare ?? []).flat(), ...(input.keepApart ?? []).flat(), ...(input.forget ?? []).flat()];
  // TODO(assistant): known refs are the rows' own refs, so a member of a hand-joined party counts as unknown. A pair
  // that still names such a member (kept in the rules and listed by rulesInForce) cannot be taken back with
  // `forget`: the call is refused as party_not_found, and the stale pair stays. Accept refs that are in plan.rules
  // or are members of a joined party.
  const unknown = named.find((ref) => !known.has(ref));
  if (unknown) throw new UnknownParty(unknown);
}

/** The rules for the whole day: a value the call gives replaces the plan's, null takes it back, and a value left out stays. */
function dayRules(rules: SeatingRules, input: RulesInput): SeatingRules {
  const { shareUpTo: _share, firstFrom: _first, otherTimes: _times, ...others } = rules;
  const share = input.shareUpTo === undefined ? rules.shareUpTo : (input.shareUpTo ?? undefined);
  // TODO(assistant): firstFrom cannot be taken back (no null, unlike shareUpTo and otherTimes). Once the assistant
  // sets 6 it can only set another number, never return to the usual 3, though the worksheet can. Allow null here
  // and in the server schema.
  const first = input.firstFrom ?? rules.firstFrom;
  const times = input.otherTimes === undefined ? rules.otherTimes : (input.otherTimes ?? undefined);
  return {
    ...others,
    ...(share === undefined ? {} : { shareUpTo: share }),
    ...(first === undefined ? {} : { firstFrom: first }),
    ...(times === undefined ? {} : { otherTimes: times }),
  };
}

/** Whether the call changes who may sit together: what a suggestion joined is then worked out again, as on the worksheet. */
const changesSharing = (input: RulesInput) =>
  input.shareUpTo !== undefined || [input.mayShare, input.keepApart, input.forget].some((list) => (list?.length ?? 0) > 0);

/** A group that may sit together: two of it kept apart before are no longer. */
const mayShare = (plan: Plan, set: string[]): Plan =>
  setRules(plan, (rules) => ({
    ...rules,
    keepApart: (rules.keepApart ?? []).filter(([a, b]) => !(set.includes(a) && set.includes(b))),
    shareSets: [...(rules.shareSets ?? []), set],
  }));

/**
 * The plan with what the call says, as one step: the day's rules first, then what it takes back, then the pairs it
 * adds. A new instruction about two parties replaces the one they had, and what an earlier rule joined is taken apart
 * so the next suggestion follows only the rules now in force.
 */
export function withRules(plan: Plan, input: RulesInput, rows: PlanRow[]): Plan {
  checkKnown(input, rows);
  // TODO(assistant): changesSharing is true for any mayShare, keepApart, forget or shareUpTo in the call, even a
  // rule already in force, and separateShared then takes apart every party not joined by hand (ADR-0038 item 4 wants
  // the rules in force followed, not groups a person settled or saved joined reservations undone). Keeping two
  // parties apart splits a seated group of three. Take apart only what the new rule contradicts.
  let next = setRules(changesSharing(input) ? separateShared(plan, rows) : plan, (rules) => dayRules(rules, input));
  for (const [a, b] of input.forget ?? []) next = unpairParties(next, a, b);
  for (const set of input.mayShare ?? []) {
    const unique = [...new Set(set)];
    if (unique.length >= 2) next = mayShare(next, unique);
  }
  for (const [a, b] of input.keepApart ?? []) if (a !== b) next = pairParties(unpairParties(next, a, b), a, b, "apart");
  return next;
}

/**
 * The rules in force for the day, every one of them, with what holds when nobody set it: the assistant reads them in
 * each answer of the plan's tools, so it follows what was said earlier without asking again.
 */
export function rulesInForce(rules: SeatingRules | undefined, name: (ref: string) => string) {
  const party = (ref: string) => ({ partyId: ref, name: name(ref) });
  return {
    seatTogether: rules?.shareUpTo ?? "nobody",
    mayShare: (rules?.shareSets ?? []).map((set) => set.map(party)),
    keepApart: (rules?.keepApart ?? []).map((pair) => pair.map(party)),
    firstFrom: rules?.firstFrom ?? FIRST_FROM,
    otherTimes: rules?.otherTimes ?? "only_when_asked",
  };
}

/** Who one step joined into one party and whose arrival it moved, for the assistant to tell the person. */
export function changedBy(before: PlanRow[], after: PlanRow[]) {
  const was = new Map(before.map((row) => [row.ref, row]));
  return {
    joinedIntoOneParty: after
      .filter((row) => row.members.length > 0 && !was.get(row.ref)?.members.length)
      .map((row) => ({ names: row.members.map((member) => member.name), guests: row.partySize, time: row.time })),
    arrivalTimesChanged: after.flatMap((row) => {
      const old = was.get(row.ref);
      return old && old.time !== row.time ? [{ partyId: row.ref, name: row.name, from: old.time, to: row.time }] : [];
    }),
  };
}

/** What the suggestion left to decide, for the assistant to tell: who has no table and why, and each option's effect. */
export function leftToDecide(read: Suggestion, name: (ref: string) => string) {
  return {
    seatedTogether: read.sharing,
    // TODO(assistant): each party left out gets its guests and arrival time but not its stay or the time it would
    // leave, so the model cannot tell the person what each needs (guests and time span) to be seated. Parties in
    // read.without with no reason in leftOut are missing too. Add stayMinutes and the end time, and list every party
    // without a table.
    withoutTable: read.leftOut.map(({ row, reason }) => ({ partyId: row.ref, name: name(row.ref), guests: row.partySize, time: row.time, reason })),
    // Each of these changes who sits together, a visit or the room: the person chooses, never the assistant.
    optionsForThePerson: [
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
