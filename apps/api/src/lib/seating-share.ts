import { type KeepApart, type SeatFirst, type SuggestParty, type SuggestTable, type Suggestion, suggestTables, type Taken } from "./seating-suggest";

/**
 * The person's seating instructions for one day (ADR-0035), as the suggestion asks them. Without an instruction to seat
 * parties together every party has a table of its own, exactly as before. Parties seated together at one table are
 * joined by the plan into one party.
 */
export interface SeatingRules extends KeepApart {
  /**
   * The circles a party is in: parties that may sit together at one table. Parties of a size the person lets share are
   * one circle, each named set another; a party shares only within one circle, so a named set is never mixed with
   * others. Empty for a party that keeps a table of its own.
   */
  circles(ref: string): number[];
  /** Parties of this many guests or more get tables first when there are not enough. */
  firstFrom: number | undefined;
}

/** Why a party is left without a table. */
export type LeftOut = "too_large" | "kept_apart" | "full";

export interface RuledSuggestion extends Suggestion {
  why: Map<string, LeftOut>;
}

/** The units a party may be given: what the layout offers during its visit, in its zone unless it may sit anywhere. */
function unitsFor(units: SuggestTable[], party: SuggestParty): SuggestTable[] {
  const offered = party.units ? new Set(party.units) : null;
  return units.filter((unit) => (!offered || offered.has(unit.id)) && (party.zone === "" || party.anywhere || unit.zone === party.zone));
}

/**
 * Whether a party left without a table had a place at a table a party it is kept apart from shares: that party sits at
 * a unit it may take, of a circle it is in, arriving with it, and the guests there and the party fit the unit.
 */
// TODO(seating): `rules.circles(other.ref)` is non-empty for a pinned booked party (`joinable` ignores `pinned`), yet the
// model never lets a fixed party share. A party left out only because a pinned party it is kept apart from holds the
// table is reported `kept_apart`; relaxing that rule changes nothing. Ignore fixed parties here.
function keptOut(party: SuggestParty, parties: SuggestParty[], units: SuggestTable[], found: Suggestion, rules: SeatingRules): boolean {
  const circles = rules.circles(party.ref);
  return parties.some((other) => {
    const tables = found.tables.get(other.ref) ?? [];
    if (other.start !== party.start || !rules.apart(party.ref, other.ref) || !rules.circles(other.ref).some((c) => circles.includes(c))) return false;
    const unit = unitsFor(units, party).find((one) => [...(one.members ?? [one.id])].sort().join() === tables.join());
    const there = parties.filter((one) => one.start === party.start && found.tables.get(one.ref)?.join() === tables.join());
    return unit !== undefined && there.reduce((sum, one) => sum + one.size, party.size) <= unit.seats;
  });
}

/** Why each party that may move is left without a table. */
function reasons(parties: SuggestParty[], units: SuggestTable[], found: Suggestion, rules: SeatingRules): Map<string, LeftOut> {
  const why = new Map<string, LeftOut>();
  for (const party of parties) {
    if (party.fixed || found.tables.get(party.ref)?.length) continue;
    if (!unitsFor(units, party).some((unit) => unit.seats >= party.size)) why.set(party.ref, "too_large");
    else why.set(party.ref, keptOut(party, parties, units, found, rules) ? "kept_apart" : "full");
  }
  return why;
}

/**
 * Tables for the day under the person's instructions, in one solve of the seating model: parties of a circle may sit
 * together, the fewest of them that seats the most, and parties kept apart never sit together (see `suggestTables`).
 * Tables are never joined and visits never shortened here.
 */
export function suggestWithRules(parties: SuggestParty[], units: SuggestTable[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules): RuledSuggestion {
  // A seated or pinned party stays where it is, at a table of its own.
  // TODO(seating): a seated or pinned (kept) party gets no circles, so the search never joins another party with it. A
  // person who decides to seat a kept party with another gets no join (see `fixed` in seating-day-suggest.ts). Make the
  // join a direct operation on the two parties, not a result of the search.
  const circled = parties.map((party) => (party.fixed ? party : { ...party, circles: rules.circles(party.ref) }));
  const found = suggestTables(circled, units, taken, seatFirst, rules.firstFrom, rules);
  return { ...found, why: reasons(circled, units, found, rules) };
}

