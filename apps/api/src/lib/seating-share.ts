import { type SeatFirst, type SuggestParty, type SuggestTable, suggestTables, type Taken, unseatedScore } from "./seating-suggest";
import { compareTables, pickTables } from "./table-pick";

/**
 * The person's seating instructions for one day (ADR-0035), as the suggestion asks them. Without an instruction to seat
 * parties together every party has a table of its own, exactly as before. Parties seated together at one table are
 * joined by the plan into one party.
 */
export interface SeatingRules {
  /** Whether the party falls under a may-share instruction at all. */
  sharer(ref: string): boolean;
  /** Whether two parties may sit at one table at the same time: an instruction covers both and they are not kept apart. */
  mayShare(a: string, b: string): boolean;
  /** Two parties the person wants never at one table, and preferably not at neighbouring ones. */
  apart(a: string, b: string): boolean;
  /** Two tables, by id, that stand next to each other. */
  neighbours(a: string, b: string): boolean;
  /** Parties of this many guests or more get tables first when there are not enough. */
  firstFrom: number | undefined;
}

/** Why a party is left without a table. */
export type LeftOut = "too_large" | "kept_apart" | "full";

export interface RuledSuggestion {
  tables: Map<string, string[]>;
  /** The parties seated at one table with others that arrive with them, to be joined into one party. */
  shared: Set<string>;
  why: Map<string, LeftOut>;
}

type Span = { start: number; end: number };
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
const sameTables = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Something at a table for a while: a party of the plan, or a hold from outside it (`ref` null), which nobody shares. */
interface Sitting extends Span {
  ref: string | null;
  size: number;
  /** The unit it was given, when it is a party that may share it. */
  unit: string | null;
}

/** Who sits where, by table, and whether a party could sit with them. */
class Board {
  private readonly at = new Map<string, Sitting[]>();
  /** Parties that had room at a shared table but for someone they are kept apart from. */
  readonly keptApart = new Set<string>();

  constructor(
    readonly units: SuggestTable[],
    private readonly rules: SeatingRules,
  ) {}

  membersOf(unit: SuggestTable): string[] {
    return unit.members ?? [unit.id];
  }

  sit(tables: readonly string[], sitting: Sitting): void {
    for (const id of tables) this.at.set(id, [...(this.at.get(id) ?? []), sitting]);
  }

  /** Everything at the unit's tables during `span`, each once. */
  around(unit: SuggestTable, span: Span): Sitting[] {
    const found = new Set<Sitting>();
    for (const id of this.membersOf(unit)) for (const sitting of this.at.get(id) ?? []) if (overlaps(sitting, span)) found.add(sitting);
    return [...found];
  }

  isFree(unit: SuggestTable, span: Span): boolean {
    return this.around(unit, span).length === 0;
  }

  /** The seats the unit would have left at its fullest moment of `party`'s visit with the party at it, or null when it may not join. */
  roomWith(unit: SuggestTable, party: SuggestParty): number | null {
    const there = this.around(unit, party);
    if (there.length === 0) return null;
    if (there.some((other) => other.ref === null || other.unit !== unit.id)) return null;
    // Parties sit together only to be joined into one party, which has one time: they arrive together (ADR-0035).
    if (there.some((other) => other.start !== party.start)) return null;
    if (there.some((other) => other.ref !== null && !this.rules.mayShare(party.ref, other.ref))) {
      if (there.every((other) => other.ref !== null && this.rules.sharer(other.ref))) this.keptApart.add(party.ref);
      return null;
    }
    const moments = [party.start, ...there.map((other) => other.start).filter((at) => at > party.start && at < party.end)];
    const fullest = Math.max(...moments.map((at) => there.reduce((sum, other) => (other.start <= at && at < other.end ? sum + other.size : sum), 0)));
    const left = unit.seats - fullest - party.size;
    return left >= 0 ? left : null;
  }

}

/** The units a party may be given: what the layout offers during its visit, in its zone. */
function unitsFor(board: Board, party: SuggestParty): SuggestTable[] {
  const offered = party.units ? new Set(party.units) : null;
  return board.units.filter((unit) => (!offered || offered.has(unit.id)) && (party.zone === "" || unit.zone === party.zone));
}

/** A table already shared by parties it may sit with, the fullest that still takes it; else a free table, the smallest. */
function placeSharer(board: Board, party: SuggestParty): SuggestTable | null {
  const units = unitsFor(board, party);
  const own = (unit: SuggestTable) => (sameTables(board.membersOf(unit), party.tables) ? 0 : 1);
  const shared = units
    .map((unit) => ({ unit, left: board.roomWith(unit, party) }))
    .filter((option): option is { unit: SuggestTable; left: number } => option.left !== null)
    .sort((a, b) => own(a.unit) - own(b.unit) || a.left - b.left || compareTables(a.unit, b.unit));
  if (shared[0]) return shared[0].unit;
  const free = units.filter((unit) => board.isFree(unit, party));
  const sent = free.find((unit) => own(unit) === 0 && unit.seats >= party.size);
  if (sent) return sent;
  const [picked] = pickTables(free, party.size) ?? [];
  return free.find((unit) => unit.id === picked) ?? null;
}

const unitOf = (units: SuggestTable[], tables: readonly string[]) =>
  units.find((unit) => sameTables(unit.members ?? [unit.id], tables))?.id ?? null;

/** The board with everything but the parties still to be placed: holds from outside, and where `placed` puts the others. */
function boardOf(units: SuggestTable[], rules: SeatingRules, taken: Taken[], parties: SuggestParty[], placed: Map<string, string[]>) {
  const board = new Board(units, rules);
  for (const hold of taken) board.sit([hold.tableId], { ...hold, ref: null, size: 0, unit: null });
  for (const party of parties) {
    const tables = placed.get(party.ref) ?? [];
    if (tables.length === 0) continue;
    const unit = rules.sharer(party.ref) ? unitOf(units, tables) : null;
    board.sit(tables, { start: party.start, end: party.end, ref: party.ref, size: party.size, unit });
  }
  return board;
}

interface Packed {
  tables: Map<string, string[]>;
  board: Board;
}

/** The parties a plan may seat together: free to move and under a may-share instruction. */
const sharersIn = (parties: SuggestParty[], rules: SeatingRules) => parties.filter((party) => !party.fixed && rules.sharer(party.ref));

/** Seats the parties that may share, together at as few tables as they can: a new table only when no shared one has room. */
function packInto(board: Board, tables: Map<string, string[]>, sharers: SuggestParty[]): void {
  const order = (a: SuggestParty, b: SuggestParty) => a.start - b.start || b.size - a.size || (a.ref < b.ref ? -1 : 1);
  for (const party of [...sharers].sort(order)) {
    const unit = placeSharer(board, party);
    const seats = unit ? board.membersOf(unit) : [];
    tables.set(party.ref, [...seats].sort());
    if (unit) board.sit(seats, { start: party.start, end: party.end, ref: party.ref, size: party.size, unit: unit.id });
  }
}

/** Everyone who may not share gets tables first, by the ordinary search, as if the others were not there; then the others share. */
function othersFirst(parties: SuggestParty[], units: SuggestTable[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules): Packed {
  const sharers = sharersIn(parties, rules);
  const rest = parties.filter((party) => !sharers.includes(party));
  const base = suggestTables(rest, units, taken, seatFirst, rules.firstFrom);
  const board = boardOf(units, rules, taken, rest, base.tables);
  const tables = new Map(base.tables);
  packInto(board, tables, sharers);
  return { tables, board };
}

/** The parties that may share sit together first; then everyone else gets tables by the ordinary search, around them. */
function sharersFirst(parties: SuggestParty[], units: SuggestTable[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules): Packed {
  const sharers = sharersIn(parties, rules);
  const rest = parties.filter((party) => !sharers.includes(party));
  const fixed = rest.filter((party) => party.fixed);
  const board = boardOf(units, rules, taken, fixed, new Map(fixed.map((party) => [party.ref, party.tables])));
  const tables = new Map<string, string[]>();
  packInto(board, tables, sharers);
  const held = sharers.flatMap((party) => (tables.get(party.ref) ?? []).map((tableId) => ({ tableId, start: party.start, end: party.end })));
  const base = suggestTables(rest, units, [...taken, ...held], seatFirst, rules.firstFrom);
  for (const [ref, seats] of base.tables) tables.set(ref, seats);
  return { tables, board };
}

/** The better of seating the others first and seating the parties that share first, by who is left without a table. */
function packSharers(parties: SuggestParty[], units: SuggestTable[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules): Packed {
  const others = othersFirst(parties, units, taken, seatFirst, rules);
  const sharing = sharersFirst(parties, units, taken, seatFirst, rules);
  const score = (packed: Packed) => leftScore(parties, packed.tables, seatFirst, rules.firstFrom);
  return better(score(sharing), score(others)) ? sharing : others;
}

/** What the parties left without a table cost, compared number by number: the same order as the search's own. */
function leftScore(parties: SuggestParty[], tables: Map<string, string[]>, seatFirst: SeatFirst, firstFrom: number | undefined): number[] {
  const movable = parties.filter((party) => !party.fixed);
  const sizes = [...new Set(movable.map((party) => party.size))].sort((a, b) => b - a);
  const zero = unseatedScore(0, seatFirst, sizes, firstFrom).map(() => 0);
  return movable
    .filter((party) => !tables.get(party.ref)?.length)
    .reduce((sum, party) => sum.map((value, i) => value + unseatedScore(party.size, seatFirst, sizes, firstFrom)[i]), zero);
}

const better = (a: number[], b: number[]) => {
  const i = a.findIndex((value, k) => value !== b[k]);
  return i >= 0 && a[i] < b[i];
};

/** A party that had a valid table of its own and that sharing left without one: it keeps a table, as the search promises. */
function strandedOwners(parties: SuggestParty[], first: Map<string, string[]>, packed: Map<string, string[]>): Set<string> {
  return new Set(parties.filter((party) => sameTables(first.get(party.ref) ?? [], party.tables) && party.tables.length && !packed.get(party.ref)?.length).map((party) => party.ref));
}

/** Packing that never leaves a party without the table it had, by letting such a party keep it and not share. Null when it cannot. */
function packKeepingTables(
  parties: SuggestParty[],
  units: SuggestTable[],
  taken: Taken[],
  seatFirst: SeatFirst,
  rules: SeatingRules,
  first: Map<string, string[]>,
): Packed | null {
  let keep = new Set<string>();
  // Each round keeps more parties out of the packing, so it ends: with nobody stranded, or with no one new to keep.
  for (;;) {
    const held = keep;
    const ruled: SeatingRules = { ...rules, sharer: (ref) => !held.has(ref) && rules.sharer(ref) };
    const packed = packSharers(parties, units, taken, seatFirst, ruled);
    const stranded = strandedOwners(parties, first, packed.tables);
    if (stranded.size === 0) return packed;
    if ([...stranded].every((ref) => keep.has(ref))) return null;
    keep = new Set([...keep, ...stranded]);
  }
}

/** The parties that sit with another party at the same table for some of their visit. */
function sharedParties(board: Board, parties: SuggestParty[], tables: Map<string, string[]>): Set<string> {
  const shared = new Set<string>();
  for (const party of parties) {
    const seats = tables.get(party.ref) ?? [];
    const unit = board.units.find((one) => sameTables(board.membersOf(one), seats));
    const others = unit ? board.around(unit, party).filter((other) => other.ref !== null && other.ref !== party.ref) : [];
    if (others.length) shared.add(party.ref);
  }
  return shared;
}

/**
 * Two parties kept apart preferably do not sit at neighbouring tables either: where they would, the one the
 * suggestion is free to move goes to a free table that seats it and stands away from the other, when there is one.
 */
function separate(parties: SuggestParty[], units: SuggestTable[], taken: Taken[], rules: SeatingRules, placed: Map<string, string[]>, shared: Set<string>) {
  const tables = new Map(placed);
  const near = (a: readonly string[], b: readonly string[]) => a.some((x) => b.some((y) => x === y || rules.neighbours(x, y)));
  for (const party of parties) {
    if (party.fixed || shared.has(party.ref) || !tables.get(party.ref)?.length) continue;
    const partners = parties.filter((other) => other.ref !== party.ref && rules.apart(party.ref, other.ref) && overlaps(party, other));
    const close = (seats: readonly string[]) => partners.some((other) => near(seats, tables.get(other.ref) ?? []));
    if (!close(tables.get(party.ref) ?? [])) continue;
    const board = boardOf(units, rules, taken, parties.filter((other) => other.ref !== party.ref), tables);
    const free = unitsFor(board, party).filter((unit) => board.isFree(unit, party) && !close(board.membersOf(unit)));
    const [picked] = pickTables(free, party.size) ?? [];
    const unit = free.find((one) => one.id === picked);
    if (unit) tables.set(party.ref, [...board.membersOf(unit)].sort());
  }
  return tables;
}

/** Why each party that may move is left without a table. */
function reasons(parties: SuggestParty[], units: SuggestTable[], tables: Map<string, string[]>, keptApart: Set<string>): Map<string, LeftOut> {
  const why = new Map<string, LeftOut>();
  const board = new Board(units, { sharer: () => false, mayShare: () => false, apart: () => false, neighbours: () => false, firstFrom: undefined });
  for (const party of parties) {
    if (party.fixed || tables.get(party.ref)?.length) continue;
    const fits = unitsFor(board, party).some((unit) => unit.seats >= party.size);
    if (!fits) why.set(party.ref, "too_large");
    else why.set(party.ref, keptApart.has(party.ref) ? "kept_apart" : "full");
  }
  return why;
}

/**
 * Tables for the day under the person's instructions. One table per party first, exactly as without them. Only when
 * that leaves someone without a table, and an instruction lets some parties share, do those parties sit together, and
 * the answer is kept only when it seats more. Tables are never joined and visits never shortened here.
 */
export function suggestWithRules(
  parties: SuggestParty[],
  units: SuggestTable[],
  taken: Taken[],
  seatFirst: SeatFirst,
  rules: SeatingRules,
): RuledSuggestion {
  const first = suggestTables(parties, units, taken, seatFirst, rules.firstFrom);
  let best: Packed = { tables: first.tables, board: boardOf(units, rules, taken, parties, first.tables) };
  const anyone = parties.some((party) => !party.fixed && rules.sharer(party.ref));
  const firstScore = leftScore(parties, first.tables, seatFirst, rules.firstFrom);
  if (anyone && firstScore.some((value) => value > 0)) {
    const packed = packKeepingTables(parties, units, taken, seatFirst, rules, first.tables);
    if (packed && better(leftScore(parties, packed.tables, seatFirst, rules.firstFrom), firstScore)) best = packed;
  }
  const shared = sharedParties(boardOf(units, rules, taken, parties, best.tables), parties, best.tables);
  const tables = separate(parties, units, taken, rules, best.tables, shared);
  return { tables, shared, why: reasons(parties, units, tables, best.board.keptApart) };
}
