import { compareTables, pickTables } from "./table-pick";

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
  /** False when the search stopped at its bound: the answer is the best found, not proven the best there is. */
  complete: boolean;
}

/**
 * How many placements the search may try. It counts steps and never time, so the same plan gives the same answer on
 * a slow machine and on a fast one.
 */
const SEARCH_STEPS = 60_000;
/** The share of the steps one party without a table may spend on making room before the whole day is searched. */
const REPAIR_STEPS = 1_500;

type Cost = number[];

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
const sameSet = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((t) => b.includes(t));

function compareCost(a: Cost, b: Cost): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const add = (a: Cost, b: Cost): Cost => a.map((value, i) => value + b[i]);

interface Item {
  party: SuggestParty;
  /** Tables it may be given: its zone, and never held by anything fixed during its stay. */
  open: number[];
  /** Its tables as sent, when they seat it and nothing fixed holds them. */
  sent: number[] | null;
  /** It had a valid table of its own, so it always keeps one. */
  keepsTable: boolean;
  conflicts: number[];
  cheapest: Cost;
}

type Span = { start: number; end: number };
/** For each party, by its index among the items, the units it is given, or null for none. */
type Assignment = (number[] | null)[];

/** The day the search works on: the units, what holds them, and the parties free to move. */
class Day {
  readonly room: SuggestTable[];
  readonly indexOf: Map<string, number>;
  readonly members: string[][];
  /** Two units that share a table cannot both be taken: a table and the join it is part of at another time. */
  readonly linked: number[][];
  readonly held = new Map<string, Span[]>();
  readonly sizes: number[];
  readonly zero: Cost;
  readonly items: Item[];
  /** Steps left for every search of the day. */
  left: number;

  constructor(parties: SuggestParty[], tables: SuggestTable[], taken: Taken[], readonly seatFirst: SeatFirst, steps: number) {
    this.room = [...tables].sort(compareTables);
    this.indexOf = new Map(this.room.map((table, i) => [table.id, i]));
    const members = this.room.map((table) => table.members ?? [table.id]);
    this.members = members;
    this.linked = members.map((ids, t) => members.flatMap((others, u) => (u !== t && others.some((id) => ids.includes(id)) ? [u] : [])));
    for (const other of taken) this.hold(other.tableId, other);
    for (const party of parties) if (party.fixed) for (const id of party.tables) this.hold(id, party);

    const order = (a: SuggestParty, b: SuggestParty) => a.start - b.start || (a.ref < b.ref ? -1 : 1);
    const movable = parties.filter((party) => !party.fixed).sort(order);
    this.sizes = [...new Set(movable.map((party) => party.size))].sort((a, b) => b - a);
    this.zero = this.unseatedCost(0).map(() => 0);
    this.items = movable.map((party) => this.itemOf(party));
    this.linkConflicts();
    this.left = steps;
  }

  private hold(id: string, span: Span): void {
    this.held.set(id, [...(this.held.get(id) ?? []), span]);
  }

  takes(set: readonly number[], t: number): boolean {
    return set.some((u) => u === t || this.linked[t].includes(u));
  }

  unseatedCost(size: number): Cost {
    if (this.seatFirst === "most_guests") return [size, 1, 0, 0, 0];
    if (this.seatFirst === "most_parties") return [1, size, 0, 0, 0];
    return [...this.sizes.map((other) => (other === size ? 1 : 0)), 0, 0, 0];
  }

  seatsOf(set: readonly number[]): number {
    return set.reduce((sum, t) => sum + this.room[t].seats, 0);
  }

  costOf(party: SuggestParty, set: readonly number[] | null): Cost {
    if (!set) return this.unseatedCost(party.size);
    const cost = [...this.zero];
    const ids = set.flatMap((t) => this.members[t]);
    const stays = ids.length === party.tables.length && ids.every((id) => party.tables.includes(id));
    cost[cost.length - 3] = stays ? 0 : 1;
    cost[cost.length - 2] = set.length - 1;
    cost[cost.length - 1] = this.seatsOf(set) - party.size;
    return cost;
  }

  pick(party: SuggestParty, from: number[]): number[] | null {
    return pickTables(from.map((t) => this.room[t]), party.size)?.flatMap((id) => this.indexOf.get(id) ?? []) ?? null;
  }

  total(assignment: Assignment): Cost {
    return this.items.reduce((sum, item, i) => add(sum, this.costOf(item.party, assignment[i])), this.zero);
  }

  private itemOf(party: SuggestParty): Item {
    const { room, members } = this;
    const clear = (t: number) => members[t].every((id) => !this.held.get(id)?.some((span) => overlaps(span, party)));
    const offered = party.units ? party.units.flatMap((id) => this.indexOf.get(id) ?? []).sort((a, b) => a - b) : room.map((_, t) => t);
    const open = offered.filter((t) => (party.zone === "" || room[t].zone === party.zone) && clear(t));
    const named = offered.filter((t) => members[t].every((id) => party.tables.includes(id)));
    const whole = named.flatMap((t) => members[t]).length === party.tables.length;
    // A person may have seated a party outside its zone. That is their decision, so it counts as a valid table.
    const adequate = named.length > 0 && whole && named.every(clear) && this.seatsOf(named) >= party.size;
    return { party, open, sent: adequate ? named : null, keepsTable: false, conflicts: [], cheapest: this.zero };
  }

  private linkConflicts(): void {
    const { items } = this;
    for (const [i, item] of items.entries()) {
      for (const [j, other] of items.entries()) if (i !== j && overlaps(item.party, other.party)) item.conflicts.push(j);
    }
    for (const item of items) {
      const clash = item.conflicts.some((j) => items[j].party.tables.some((id) => item.party.tables.includes(id)));
      item.keepsTable = item.sent !== null && !clash;
      const picked = this.pick(item.party, item.open);
      const options = [item.sent, picked].flatMap((set) => (set ? [this.costOf(item.party, set)] : []));
      item.cheapest = options.sort(compareCost)[0] ?? this.unseatedCost(item.party.size);
    }
  }
}

/** One party being decided inside a search, with what the search has fixed so far. */
interface Step {
  i: number;
  item: Item;
  /** The bound without this party's least cost. */
  without: Cost;
  rest: number[];
  moved: number;
  tried: number[][];
}

/**
 * The best placement in which the `waiting` parties are decided and any other party stays at its `base` tables
 * unless one of them, or a party moved because of them, takes one. `limit` is the cost to beat.
 */
class Search {
  private best: Assignment | null = null;
  private bestCost: Cost;
  private spent = 0;
  private capped = false;
  private readonly placed: Assignment;
  private readonly decided: boolean[];
  private readonly queued: boolean[];
  private readonly baseCost: Cost[];

  constructor(
    private readonly day: Day,
    base: Assignment,
    private readonly waiting: number[],
    private readonly budget: number,
    limit: Cost,
    private readonly maxMoved = Number.POSITIVE_INFINITY,
  ) {
    const { items } = day;
    this.bestCost = limit;
    this.placed = [...base];
    this.decided = items.map(() => false);
    this.queued = items.map(() => false);
    for (const i of waiting) this.queued[i] = true;
    this.baseCost = items.map((item, i) => day.costOf(item.party, base[i]));
  }

  run() {
    const { items, zero } = this.day;
    const start = items.reduce((sum, item, i) => add(sum, this.queued[i] ? item.cheapest : this.baseCost[i]), zero);
    this.visit(this.waiting, start, 0);
    return { best: this.best, cost: this.bestCost, complete: !this.capped };
  }

  private outOfSteps(): boolean {
    if (this.spent < this.budget && this.day.left > 0) return false;
    this.capped = true;
    return true;
  }

  private spend(): void {
    this.spent++;
    this.day.left--;
  }

  private free(i: number, t: number): boolean {
    const { placed, decided } = this;
    return !this.day.items[i].conflicts.some((j) => decided[j] && placed[j] && this.day.takes(placed[j], t));
  }

  private displacedBy(i: number, set: readonly number[]): number[] {
    const { placed, decided, queued } = this;
    return this.day.items[i].conflicts.filter((j) => !decided[j] && !queued[j] && placed[j]?.some((t) => this.day.takes(set, t)));
  }

  /** `bound` is what the decided parties cost plus the least the others can cost. */
  private visit(queue: number[], bound: Cost, moved: number): void {
    if (compareCost(bound, this.bestCost) >= 0) return;
    if (queue.length === 0) {
      this.best = this.placed.map((set, i) => (this.decided[i] || !this.queued[i] ? set : null));
      this.bestCost = bound;
      return;
    }
    const [i, ...rest] = queue;
    const item = this.day.items[i];
    const step: Step = { i, item, without: bound.map((value, k) => value - item.cheapest[k]), rest, moved, tried: [] };
    const open = item.open.filter((t) => this.free(i, t));
    this.trySingles(step, open);
    this.tryJoins(step, open);
    if (!item.keepsTable) this.attempt(step, null);
  }

  private attempt(step: Step, set: number[] | null): void {
    if (this.outOfSteps()) return;
    this.spend();
    const { i, item } = step;
    const { items } = this.day;
    let next = add(step.without, this.day.costOf(item.party, set));
    if (compareCost(next, this.bestCost) >= 0) return;
    const displaced = set ? this.displacedBy(i, set) : [];
    if (step.moved + displaced.length > this.maxMoved) {
      this.capped = true;
      return;
    }
    // A party that loses its table has to move: that is one move at least, whatever it is given.
    for (const j of displaced) {
      next = next.map((value, k) => value - this.baseCost[j][k] + items[j].cheapest[k]);
    }
    const before = this.placed[i];
    this.placed[i] = set;
    this.decided[i] = true;
    for (const j of displaced) this.queued[j] = true;
    this.visit([...displaced, ...step.rest], next, step.moved + displaced.length);
    for (const j of displaced) this.queued[j] = false;
    this.decided[i] = false;
    this.placed[i] = before;
  }

  private once(step: Step, set: number[]): void {
    if (step.tried.some((other) => sameSet(other, set))) return;
    step.tried.push(set);
    this.attempt(step, set);
  }

  /** Its tables as sent, then a set of tables nobody holds, then each table that seats the party alone. */
  private trySingles(step: Step, open: number[]): void {
    const { i, item } = step;
    const { room } = this.day;
    if (item.sent?.every((t) => this.free(i, t))) this.once(step, item.sent);
    // Tables nobody holds come before tables another party would have to leave.
    const holders = new Map(open.map((t) => [t, this.displacedBy(i, [t]).length]));
    const empty = open.filter((t) => holders.get(t) === 0);
    const handy = this.day.pick(item.party, empty);
    if (handy) this.once(step, handy);
    const singles = open
      .filter((t) => room[t].seats >= item.party.size)
      .sort((a, b) => (holders.get(a) ?? 0) - (holders.get(b) ?? 0) || room[a].seats - room[b].seats || a - b);
    for (const t of singles) this.once(step, [t]);
  }

  // Joined tables, smallest joins first. Largest seats first inside a join, so every join found needs all of its
  // tables: the last one added is its smallest, and without it the party did not fit.
  private tryJoins(step: Step, open: number[]): void {
    const { room, zero } = this.day;
    const bySeats = open.filter((t) => room[t].seats < step.item.party.size).sort((a, b) => room[b].seats - room[a].seats || a - b);
    for (let size = 2; size <= bySeats.length; size++) {
      const floor = [...zero];
      floor[floor.length - 2] = size - 1;
      if (compareCost(add(step.without, floor), this.bestCost) >= 0 || this.outOfSteps()) break;
      this.join(step, bySeats, { from: 0, chosen: [], seats: 0, size });
    }
  }

  private join(step: Step, bySeats: number[], { from, chosen, seats, size }: { from: number; chosen: number[]; seats: number; size: number }): void {
    const { room } = this.day;
    const need = step.item.party.size;
    for (let k = from; k < bySeats.length && !this.outOfSteps(); k++) {
      const t = bySeats[k];
      const total = seats + room[t].seats;
      if (chosen.length + 1 === size) {
        if (total < need) return;
        this.once(step, [...chosen, t]);
      } else if (total < need) {
        this.spend();
        if (total + room[t].seats * (size - chosen.length - 1) < need) return;
        this.join(step, bySeats, { from: k + 1, chosen: [...chosen, t], seats: total, size });
      }
    }
  }
}

/** Seats one party without a valid table, moving as few others as it can, within its share of the steps. */
function makeRoomFor(day: Day, answer: Assignment, i: number, repairSteps: number, steps: number): Assignment {
  let current = answer;
  for (let moves = 0; moves <= day.items.length; moves++) {
    const found = new Search(day, current, [i], repairSteps, day.total(current), moves).run();
    if (found.best) current = found.best;
    if (found.best || found.complete || day.left <= steps / 2) break;
    if (moves >= 4) break;
  }
  return current;
}

/**
 * Tables for every party that is free to move. Compared strictly in this order: who is left without a table (by
 * `seatFirst`), the fewest parties moved from the plan as sent, the fewest tables joined, the fewest spare seats.
 *
 * The search starts from the parties that have no valid table and moves another party only when one of them needs
 * its table, so a day that is already fine costs nothing. A first pass seats those parties one at a time, with as
 * few moves as it can, which gives a good answer early. Then branch and bound looks for a better one over the whole
 * day until it has proved there is none or has used its steps.
 */
export function suggestTables(
  parties: SuggestParty[],
  tables: SuggestTable[],
  taken: Taken[],
  seatFirst: SeatFirst = "biggest_groups",
  steps = SEARCH_STEPS,
): Suggestion {
  const day = new Day(parties, tables, taken, seatFirst, steps);
  const { items, members } = day;

  // Who has to be decided first: the parties without a valid table, in the order Seat first gives them.
  const waiting = items.flatMap((item, i) => (item.keepsTable ? [] : [i]));
  const importance = (a: number, b: number) =>
    (seatFirst === "most_parties" ? items[a].party.size - items[b].party.size : items[b].party.size - items[a].party.size) || a - b;
  waiting.sort(importance);

  const sent = items.map((item) => (item.keepsTable ? item.sent : null));
  let answer = sent;
  const repairSteps = Math.min(REPAIR_STEPS, Math.floor(steps / 2 / Math.max(1, waiting.length)));
  for (const i of waiting) answer = makeRoomFor(day, answer, i, repairSteps, steps);

  const whole = new Search(day, sent, waiting, day.left, day.total(answer)).run();
  if (whole.best) answer = whole.best;

  const result = new Map<string, string[]>();
  for (const party of parties) if (party.fixed) result.set(party.ref, [...party.tables]);
  for (const [i, item] of items.entries()) result.set(item.party.ref, (answer[i] ?? []).flatMap((t) => members[t]).sort());
  return { tables: result, complete: whole.complete };
}
