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
  /** Seated or pinned: it stays where it is. */
  fixed: boolean;
}

/** A table held by something that is not part of the plan, such as last night's late party. */
export interface Taken {
  tableId: string;
  start: number;
  end: number;
}

export interface Suggestion {
  tables: Map<string, string[]>;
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

/**
 * The score of a placement: what Seat first counts, then moves, then tables joined, then spare seats. Which of equal
 * tables a party gets is the solver's choice, the same every time for the same day.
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
    return [...unseatedScore(size, this.seatFirst, this.sizes, this.firstFrom), 0, 0, 0];
  }

  /** What a party costs at `count` units that hold `ids` and seat `seats`. */
  seated(party: SuggestParty, ids: string[], seats: number, count: number): Cost {
    const cost = [...this.zero];
    const stays = ids.length === party.tables.length && ids.every((id) => party.tables.includes(id));
    cost[cost.length - 3] = stays ? 0 : 1;
    cost[cost.length - 2] = count - 1;
    cost[cost.length - 1] = seats - party.size;
    return cost;
  }
}

/** Its tables as sent, as units, when they seat it and nothing outside the plan holds them; else null. */
function sentOf(room: Room, party: SuggestParty): number[] | null {
  const named = room.offered(party).filter((t) => room.members[t].every((id) => party.tables.includes(id)));
  const whole = named.flatMap((t) => room.members[t]).length === party.tables.length;
  // A person may have seated a party outside its zone. That is their decision, so it counts as a valid table.
  const adequate = named.length > 0 && whole && named.every((t) => room.clear(t, party)) && room.seatsOf(named) >= party.size;
  return adequate ? named : null;
}

/**
 * The choices of a party: its tables as sent, and each single unit in its zone that seats it and nothing outside
 * holds. Never tables joined by the suggestion: joining is the person's choice (a join a layout sets up is one unit).
 */
function choicesOf(room: Room, scale: Scale, party: SuggestParty, sent: number[] | null): Choice[] {
  const choice = (units: number[]): Choice => {
    const tables = units.flatMap((t) => room.members[t]).sort();
    return { tables, cost: scale.seated(party, tables, room.seatsOf(units), units.length) };
  };
  const singles = room
    .offered(party)
    .filter((t) => (party.zone === "" || room.room[t].zone === party.zone) && room.clear(t, party) && room.room[t].seats >= party.size)
    .filter((t) => !(sent?.length === 1 && sent[0] === t));
  return [...(sent ? [choice(sent)] : []), ...singles.map((t) => choice([t]))];
}

/** A party that had a valid table nobody else in the plan was sent to keeps one: it never waits. */
function seatablesOf(room: Room, scale: Scale, movable: SuggestParty[]): Seatable[] {
  const sents = movable.map((party) => sentOf(room, party));
  return movable.map((party, i) => {
    const clash = movable.some((other, j) => j !== i && overlaps(other, party) && other.tables.some((id) => party.tables.includes(id)));
    const keeps = sents[i] !== null && !clash;
    return { start: party.start, end: party.end, size: party.size, choices: choicesOf(room, scale, party, sents[i]), waiting: keeps ? null : scale.waiting(party.size) };
  });
}

/**
 * Of parties alike in everything that counts (times, size, choices and their costs), the first in arrival order get
 * the places the answer gives them, and the later ones wait: the same score, and the order a person expects.
 */
function firstSeated(seatables: Seatable[], chosen: number[]): number[] {
  const alike = new Map<string, number[]>();
  for (const [i, one] of seatables.entries()) {
    const key = JSON.stringify([one.start, one.end, one.size, one.waiting, one.choices]);
    alike.set(key, [...(alike.get(key) ?? []), i]);
  }
  const out = [...chosen];
  for (const group of alike.values()) {
    const places = group.map((i) => chosen[i]).sort((a, b) => (a < 0 ? 1 : 0) - (b < 0 ? 1 : 0));
    for (const [k, i] of group.entries()) out[i] = places[k];
  }
  return out;
}

/**
 * Tables for every party that is free to move, the best there is. Compared strictly in this order: who is left without
 * a table (by `firstFrom`, then `seatFirst`), the fewest parties moved from the plan as sent, the fewest tables joined,
 * the fewest spare seats. A party with a valid table of its own always keeps one. The answer is proven the best: see
 * `seating-model.ts` for the integer program and how it is solved.
 */
export function suggestTables(
  parties: SuggestParty[],
  tables: SuggestTable[],
  taken: Taken[],
  seatFirst: SeatFirst = "biggest_groups",
  firstFrom?: number,
): Suggestion {
  const order = (a: SuggestParty, b: SuggestParty) => a.start - b.start || b.size - a.size || (a.ref < b.ref ? -1 : 1);
  const movable = parties.filter((party) => !party.fixed).sort(order);
  const room = new Room(tables, taken, parties.filter((party) => party.fixed));
  const scale = new Scale(movable, seatFirst, firstFrom);
  const seatables = seatablesOf(room, scale, movable);
  const chosen = firstSeated(seatables, solveSeating(seatables, scale.zero.length));
  const result = new Map<string, string[]>();
  for (const party of parties) if (party.fixed) result.set(party.ref, [...party.tables]);
  for (const [i, party] of movable.entries()) result.set(party.ref, chosen[i] < 0 ? [] : seatables[i].choices[chosen[i]].tables);
  return { tables: result };
}
