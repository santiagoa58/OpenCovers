import { type Choice, type Cost, type Seatable, solveSeating } from "./seating-model";
import { compareTables } from "./table-pick";

export const SEAT_FIRST = ["biggest_groups", "most_guests", "most_parties"] as const;
/** Who gets a table when not everyone fits. */
export type SeatFirst = (typeof SEAT_FIRST)[number];

/** Something a party can be given as one table: a table, or a join of the floor layout (ADR-0032). */
export interface SuggestTable {
  id: string;
  /** The tables of a join. Left out for a single table, which is its own only member. */
  members?: string[];
  name: string;
  seats: number;
  zone: string;
}

export interface SuggestParty {
  ref: string;
  /** Milliseconds. The party holds its tables from `start` up to, not including, `end`. */
  start: number;
  end: number;
  size: number;
  zone: string;
  /** The ids, among the tables of the suggestion, that the layout offers for its visit. Left out when it offers them all. */
  units?: string[];
  /** Its tables in the plan as sent. */
  tables: string[];
  /** Seated or pinned: it stays where it is, at a table of its own. */
  fixed: boolean;
  /**
   * The circles of parties it may sit with at one table, when they arrive together (ADR-0035): a party shares only with
   * parties of one circle it is in. Left out or empty: a table of its own.
   */
  circles?: number[];
  /** It may be given a table outside its area, at a cost: the layout closed tables there (ADR-0032). */
  anywhere?: boolean;
}

/** Parties the person keeps apart: never at one table, and preferably not at neighbouring ones (ADR-0035). */
export interface KeepApart {
  apart(a: string, b: string): boolean;
  /** Two tables, by id, that stand next to each other. */
  neighbours(a: string, b: string): boolean;
}

/** A table held by something that is not part of the plan, such as last night's late party. */
export interface Taken {
  tableId: string;
  start: number;
  end: number;
}

export interface Suggestion {
  tables: Map<string, string[]>;
  /** The parties seated at one table with others of their circle that arrive with them, to be joined into one party. */
  shared: Set<string>;
}

/**
 * What one party left without a table costs, compared number by number: first whether it is one of the parties of
 * `firstFrom` or more, which get tables first when there are not enough, then what Seat first counts. `sizes` are the
 * party sizes of the day from the largest down.
 */
export function unseatedScore(size: number, seatFirst: SeatFirst, sizes: number[], firstFrom: number | undefined): number[] {
  const first = firstFrom === undefined ? [] : [size >= firstFrom ? 1 : 0];
  if (seatFirst === "most_guests") return [...first, size, 1];
  if (seatFirst === "most_parties") return [...first, 1, size];
  return [...first, ...sizes.map((other) => (other === size ? 1 : 0))];
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

type Span = { start: number; end: number };

/** The units of the day, in the fixed order of `compareTables`, and what holds them from outside the search. */
class Room {
  readonly room: SuggestTable[];
  readonly indexOf: Map<string, number>;
  readonly members: string[][];
  readonly collides: number[][];
  readonly held = new Map<string, Span[]>();

  constructor(tables: SuggestTable[], taken: Taken[], fixed: SuggestParty[]) {
    this.room = [...tables].sort(compareTables);
    this.indexOf = new Map(this.room.map((table, i) => [table.id, i]));
    const members = this.room.map((table) => table.members ?? [table.id]);
    this.members = members;
    // A table and a join it is part of cannot be used at the same time: each collides with itself and with those.
    this.collides = members.map((ids, t) => members.flatMap((others, u) => (u === t || others.some((id) => ids.includes(id)) ? [u] : [])));
    for (const other of taken) this.hold(other.tableId, other);
    for (const party of fixed) for (const id of party.tables) this.hold(id, party);
  }

  private hold(id: string, span: Span): void {
    this.held.set(id, [...(this.held.get(id) ?? []), span]);
  }

  clear(t: number, span: Span): boolean {
    return this.members[t].every((id) => !this.held.get(id)?.some((other) => overlaps(other, span)));
  }

  seatsOf(set: readonly number[]): number {
    return set.reduce((sum, t) => sum + this.room[t].seats, 0);
  }

  /** The units a party is offered by the layout during its visit. */
  offered(party: SuggestParty): number[] {
    return party.units ? party.units.flatMap((id) => this.indexOf.get(id) ?? []).sort((a, b) => a - b) : this.room.map((_, t) => t);
  }
}


/** The goals after who is left without a table, in their order (see `suggestTables`). */
const AFTER = ["outside", "joins", "near", "moved", "joined", "spare"] as const;
type Goal = (typeof AFTER)[number];

/**
 * The score of a placement: what Seat first counts, then the goals of `AFTER`. Which of equal tables a party gets is
 * the solver's choice, the same every time for the same day.
 */
class Scale {
  readonly zero: Cost;
  private readonly sizes: number[];

  constructor(
    movable: SuggestParty[],
    private readonly seatFirst: SeatFirst,
    private readonly firstFrom: number | undefined,
  ) {
    this.sizes = [...new Set(movable.map((party) => party.size))].sort((a, b) => b - a);
    this.zero = this.waiting(0).map(() => 0);
  }

  /** What a party costs without a table. */
  waiting(size: number): Cost {
    return [...unseatedScore(size, this.seatFirst, this.sizes, this.firstFrom), ...AFTER.map(() => 0)];
  }

  /** A cost of these goals only. */
  of(goals: Partial<Record<Goal, number>>): Cost {
    const cost = [...this.zero];
    for (const [k, goal] of AFTER.entries()) cost[cost.length - AFTER.length + k] = goals[goal] ?? 0;
    return cost;
  }
}

/** One way to seat a party, before it is a choice: the units it takes, and what it costs besides the table itself. */
interface Place {
  units: number[];
  outside: number;
}

const sameTables = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Its tables as sent, as units, when they seat it and nothing outside the plan holds them; else null. */
function sentOf(room: Room, party: SuggestParty): number[] | null {
  const named = room.offered(party).filter((t) => room.members[t].every((id) => party.tables.includes(id)));
  const whole = named.flatMap((t) => room.members[t]).length === party.tables.length;
  // A person may have seated a party outside its zone. That is their decision, so it counts as a valid table.
  const adequate = named.length > 0 && whole && named.every((t) => room.clear(t, party)) && room.seatsOf(named) >= party.size;
  return adequate ? named : null;
}

/**
 * Where a party may sit: its tables as sent, and each single unit in its zone that seats it and nothing outside holds
 * (in any zone when it may sit `anywhere`, at a cost). Never tables joined by the suggestion: joining is the person's
 * choice (a join a layout sets up is one unit).
 */
function placesOf(room: Room, party: SuggestParty, sent: number[] | null): Place[] {
  const outside = (t: number) => (party.zone !== "" && room.room[t].zone !== party.zone ? 1 : 0);
  const singles = room
    .offered(party)
    .filter((t) => (party.anywhere || outside(t) === 0) && room.clear(t, party) && room.room[t].seats >= party.size)
    .filter((t) => !(sent?.length === 1 && sent[0] === t));
  return [...(sent ? [{ units: sent, outside: 0 }] : []), ...singles.map((t) => ({ units: [t], outside: outside(t) }))];
}

/**
 * The choices of a party at its places. A table of its own costs its spare seats. A party of a circle has instead one
 * choice per circle, as one of the guests of a shared table: it counts one more party seated at a table another has
 * (`joins`) and takes its guests from the spare seats, while the table itself, once, counts one party fewer and all its
 * seats (`open`). A table with one party of a circle then costs exactly what a table of its own costs.
 */
function choicesOf(room: Room, scale: Scale, party: SuggestParty, places: Place[], near: (tables: string[]) => number): Choice[] {
  return places.flatMap(({ units, outside }) => {
    const tables = units.flatMap((t) => room.members[t]).sort();
    const seats = room.seatsOf(units);
    const goals = { outside, near: near(tables), moved: sameTables(tables, party.tables) ? 0 : 1 };
    if (!party.circles?.length) return [{ tables, cost: scale.of({ ...goals, joined: units.length - 1, spare: seats - party.size }) }];
    const open = scale.of({ joins: -1, joined: units.length - 1, spare: seats });
    const cost = scale.of({ ...goals, joins: 1, spare: -party.size });
    return party.circles.map((circle) => ({ tables, cost, shared: { circle, seats, open } }));
  });
}

/** Whether two sets of tables are the same or stand next to each other. */
const nearTest = (keep: KeepApart) => (a: string[], b: string[]) => a.some((x) => b.some((y) => x === y || keep.neighbours(x, y)));

/**
 * A party that had a valid table nobody else in the plan was sent to keeps one: it never waits. A place near a seated
 * or pinned party it is kept apart from costs `near`, as the model counts a pair of parties free to move.
 */
function seatablesOf(room: Room, scale: Scale, parties: SuggestParty[], movable: SuggestParty[], keep: KeepApart | undefined): Seatable[] {
  const fixed = parties.filter((party) => party.fixed);
  return movable.map((party) => {
    const sent = sentOf(room, party);
    const clash = movable.some((other) => other !== party && overlaps(other, party) && other.tables.some((id) => party.tables.includes(id)));
    const kept = keep ? fixed.filter((other) => overlaps(other, party) && keep.apart(party.ref, other.ref)) : [];
    const near = (tables: string[]) => (keep && kept.some((other) => nearTest(keep)(tables, other.tables)) ? 1 : 0);
    const choices = choicesOf(room, scale, party, placesOf(room, party, sent), near);
    return { start: party.start, end: party.end, size: party.size, choices, waiting: sent !== null && !clash ? null : scale.waiting(party.size) };
  });
}

/**
 * Of parties alike in everything that counts (times, size, choices and their costs), the first in arrival order get
 * the places the answer gives them, and the later ones wait: the same score, and the order a person expects. A party
 * kept apart from another is like no other.
 */
function firstSeated(seatables: Seatable[], chosen: number[], kept: Set<number>): number[] {
  const alike = new Map<string, number[]>();
  for (const [i, one] of seatables.entries()) {
    const key = JSON.stringify([one.start, one.end, one.size, one.waiting, one.choices, kept.has(i) ? i : null]);
    alike.set(key, [...(alike.get(key) ?? []), i]);
  }
  const out = [...chosen];
  for (const group of alike.values()) {
    const places = group.map((i) => chosen[i]).sort((a, b) => (a < 0 ? 1 : 0) - (b < 0 ? 1 : 0));
    for (const [k, i] of group.entries()) out[i] = places[k];
  }
  return out;
}

/** The pairs of parties free to move that are kept apart, by index. */
function apartPairs(movable: SuggestParty[], keep: KeepApart | undefined): [number, number][] {
  if (!keep) return [];
  return movable.flatMap((party, i) => movable.slice(i + 1).flatMap((other, k) => (keep.apart(party.ref, other.ref) ? [[i, i + 1 + k] as [number, number]] : [])));
}

/** The parties at a table shared with another party of their circle that arrives with them. */
function sharedOf(seatables: Seatable[], chosen: number[], movable: SuggestParty[]): Set<string> {
  const keyOf = (i: number) => {
    const choice = seatables[i].choices[chosen[i]];
    return choice?.shared ? JSON.stringify([choice.tables, seatables[i].start, choice.shared.circle]) : null;
  };
  const count = new Map<string, number>();
  for (const i of movable.keys()) {
    const key = keyOf(i);
    if (key) count.set(key, (count.get(key) ?? 0) + 1);
  }
  return new Set(movable.filter((_, i) => (count.get(keyOf(i) ?? "") ?? 0) > 1).map((party) => party.ref));
}

/**
 * Tables for every party that is free to move, the best there is. Compared strictly in this order: who is left without
 * a table (by `firstFrom`, then `seatFirst`); the fewest parties outside the area they asked for (only those that may sit
 * `anywhere`); the fewest parties seated at a table another party of their circle has, so parties share only to seat
 * more (ADR-0035); the fewest pairs kept apart at neighbouring tables; the fewest parties moved from the plan as sent;
 * the fewest tables joined; the fewest spare seats. A party with a valid table of its own always keeps one. The answer
 * is proven the best: see `seating-model.ts` for the integer program and how it is solved.
 */
export function suggestTables(
  parties: SuggestParty[],
  tables: SuggestTable[],
  taken: Taken[],
  seatFirst: SeatFirst = "biggest_groups",
  firstFrom?: number,
  keep?: KeepApart,
): Suggestion {
  const order = (a: SuggestParty, b: SuggestParty) => a.start - b.start || b.size - a.size || (a.ref < b.ref ? -1 : 1);
  const movable = parties.filter((party) => !party.fixed).sort(order);
  const room = new Room(tables, taken, parties.filter((party) => party.fixed));
  const scale = new Scale(movable, seatFirst, firstFrom);
  const seatables = seatablesOf(room, scale, parties, movable, keep);
  const pairs = apartPairs(movable, keep);
  const apart = keep && { pairs, near: nearTest(keep), cost: scale.of({ near: 1 }) };
  const solved = solveSeating(seatables, scale.zero.length, apart);
  const chosen = firstSeated(seatables, solved, new Set(pairs.flat()));
  const result = new Map<string, string[]>();
  for (const party of parties) if (party.fixed) result.set(party.ref, [...party.tables]);
  for (const [i, party] of movable.entries()) result.set(party.ref, chosen[i] < 0 ? [] : seatables[i].choices[chosen[i]].tables);
  return { tables: result, shared: sharedOf(seatables, chosen, movable) };
}
