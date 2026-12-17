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
  const room = [...tables].sort(compareTables);
  const indexOf = new Map(room.map((table, i) => [table.id, i]));
  const members = room.map((table) => table.members ?? [table.id]);
  /** Two units that share a table cannot both be taken: a table and the join it is part of at another time. */
  const linked = members.map((ids, t) => members.flatMap((others, u) => (u !== t && others.some((id) => ids.includes(id)) ? [u] : [])));
  const takes = (set: readonly number[], t: number) => set.some((u) => u === t || linked[t].includes(u));
  const held = new Map<string, { start: number; end: number }[]>();
  const hold = (id: string, span: { start: number; end: number }) => held.set(id, [...(held.get(id) ?? []), span]);
  for (const other of taken) hold(other.tableId, other);
  for (const party of parties) if (party.fixed) for (const id of party.tables) hold(id, party);

  const order = (a: SuggestParty, b: SuggestParty) => a.start - b.start || (a.ref < b.ref ? -1 : 1);
  const movable = parties.filter((party) => !party.fixed).sort(order);
  const sizes = [...new Set(movable.map((party) => party.size))].sort((a, b) => b - a);

  const unseatedCost = (size: number): Cost => {
    if (seatFirst === "most_guests") return [size, 1, 0, 0, 0];
    if (seatFirst === "most_parties") return [1, size, 0, 0, 0];
    return [...sizes.map((other) => (other === size ? 1 : 0)), 0, 0, 0];
  };
  const zero: Cost = unseatedCost(0).map(() => 0);
  const seatsOf = (set: readonly number[]) => set.reduce((sum, t) => sum + room[t].seats, 0);
  const costOf = (party: SuggestParty, set: readonly number[] | null): Cost => {
    if (!set) return unseatedCost(party.size);
    const cost = [...zero];
    const ids = set.flatMap((t) => members[t]);
    const stays = ids.length === party.tables.length && ids.every((id) => party.tables.includes(id));
    cost[cost.length - 3] = stays ? 0 : 1;
    cost[cost.length - 2] = set.length - 1;
    cost[cost.length - 1] = seatsOf(set) - party.size;
    return cost;
  };
  const pick = (party: SuggestParty, from: number[]) =>
    pickTables(from.map((t) => room[t]), party.size)?.map((id) => indexOf.get(id)!) ?? null;

  const items: Item[] = movable.map((party) => {
    const clear = (t: number) => members[t].every((id) => !held.get(id)?.some((span) => overlaps(span, party)));
    const offered = party.units ? party.units.map((id) => indexOf.get(id)!).sort((a, b) => a - b) : room.map((_, t) => t);
    const open = offered.filter((t) => (party.zone === "" || room[t].zone === party.zone) && clear(t));
    const named = offered.filter((t) => members[t].every((id) => party.tables.includes(id)));
    const whole = named.flatMap((t) => members[t]).length === party.tables.length;
    // A person may have seated a party outside its zone. That is their decision, so it counts as a valid table.
    const adequate = named.length > 0 && whole && named.every(clear) && seatsOf(named) >= party.size;
    return { party, open, sent: adequate ? named : null, keepsTable: false, conflicts: [], cheapest: zero };
  });
  for (const [i, item] of items.entries()) {
    for (const [j, other] of items.entries()) if (i !== j && overlaps(item.party, other.party)) item.conflicts.push(j);
  }
  for (const item of items) {
    const clash = item.conflicts.some((j) => items[j].party.tables.some((id) => item.party.tables.includes(id)));
    item.keepsTable = item.sent !== null && !clash;
    const picked = pick(item.party, item.open);
    const options = [item.sent, picked].flatMap((set) => (set ? [costOf(item.party, set)] : []));
    item.cheapest = options.sort(compareCost)[0] ?? unseatedCost(item.party.size);
  }

  let left = steps;

  /**
   * The best placement in which the `waiting` parties are decided and any other party stays at its `base` tables
   * unless one of them, or a party moved because of them, takes one. `limit` is the cost to beat.
   */
  function search(base: (number[] | null)[], waiting: number[], budget: number, limit: Cost, maxMoved = Number.POSITIVE_INFINITY) {
    let best: (number[] | null)[] | null = null;
    let bestCost = limit;
    let spent = 0;
    let capped = false;
    const placed: (number[] | null)[] = [...base];
    const decided = items.map(() => false);
    const queued = items.map(() => false);
    for (const i of waiting) queued[i] = true;
    const baseCost = items.map((item, i) => costOf(item.party, base[i]));

    const outOfSteps = () => {
      if (spent < budget && left > 0) return false;
      capped = true;
      return true;
    };
    const free = (i: number, t: number) =>
      !items[i].conflicts.some((j) => decided[j] && placed[j] && takes(placed[j], t));
    const displacedBy = (i: number, set: readonly number[]) =>
      items[i].conflicts.filter((j) => !decided[j] && !queued[j] && placed[j]?.some((t) => takes(set, t)));

    /** `bound` is what the decided parties cost plus the least the others can cost. */
    function visit(queue: number[], bound: Cost, moved: number) {
      if (compareCost(bound, bestCost) >= 0) return;
      if (queue.length === 0) {
        best = placed.map((set, i) => (decided[i] || !queued[i] ? set : null));
        bestCost = bound;
        return;
      }
      const [i, ...rest] = queue;
      const item = items[i];
      const without = bound.map((value, k) => value - item.cheapest[k]);
      const tried: number[][] = [];

      const attempt = (set: number[] | null) => {
        if (outOfSteps()) return;
        spent++;
        left--;
        let next = add(without, costOf(item.party, set));
        if (compareCost(next, bestCost) >= 0) return;
        const displaced = set ? displacedBy(i, set) : [];
        if (moved + displaced.length > maxMoved) {
          capped = true;
          return;
        }
        // A party that loses its table has to move: that is one move at least, whatever it is given.
        for (const j of displaced) {
          next = next.map((value, k) => value - baseCost[j][k] + items[j].cheapest[k]);
        }
        const before = placed[i];
        placed[i] = set;
        decided[i] = true;
        for (const j of displaced) queued[j] = true;
        visit([...displaced, ...rest], next, moved + displaced.length);
        for (const j of displaced) queued[j] = false;
        decided[i] = false;
        placed[i] = before;
      };
      const once = (set: number[]) => {
        if (tried.some((other) => sameSet(other, set))) return;
        tried.push(set);
        attempt(set);
      };

      const open = item.open.filter((t) => free(i, t));
      if (item.sent?.every((t) => free(i, t))) once(item.sent);
      // Tables nobody holds come before tables another party would have to leave.
      const holders = new Map(open.map((t) => [t, displacedBy(i, [t]).length]));
      const empty = open.filter((t) => holders.get(t) === 0);
      const handy = pick(item.party, empty);
      if (handy) once(handy);
      const singles = open
        .filter((t) => room[t].seats >= item.party.size)
        .sort((a, b) => holders.get(a)! - holders.get(b)! || room[a].seats - room[b].seats || a - b);
      for (const t of singles) once([t]);

      // Joined tables, smallest joins first. Largest seats first inside a join, so every join found needs all of its
      // tables: the last one added is its smallest, and without it the party did not fit.
      const bySeats = open.filter((t) => room[t].seats < item.party.size).sort((a, b) => room[b].seats - room[a].seats || a - b);
      const join = (from: number, chosen: number[], seats: number, size: number) => {
        for (let k = from; k < bySeats.length && !outOfSteps(); k++) {
          const t = bySeats[k];
          const total = seats + room[t].seats;
          if (chosen.length + 1 === size) {
            if (total < item.party.size) return;
            once([...chosen, t]);
          } else if (total < item.party.size) {
            spent++;
            left--;
            if (total + room[t].seats * (size - chosen.length - 1) < item.party.size) return;
            join(k + 1, [...chosen, t], total, size);
          }
        }
      };
      for (let size = 2; size <= bySeats.length; size++) {
        const floor = [...zero];
        floor[floor.length - 2] = size - 1;
        if (compareCost(add(without, floor), bestCost) >= 0 || outOfSteps()) break;
        join(0, [], 0, size);
      }
      if (!item.keepsTable) attempt(null);
    }

    const start = items.reduce((sum, item, i) => add(sum, queued[i] ? item.cheapest : baseCost[i]), zero);
    visit(waiting, start, 0);
    return { best: best as (number[] | null)[] | null, cost: bestCost, complete: !capped };
  }

  // Who has to be decided first: the parties without a valid table, in the order Seat first gives them.
  const waiting = items.flatMap((item, i) => (item.keepsTable ? [] : [i]));
  const importance = (a: number, b: number) =>
    (seatFirst === "most_parties" ? items[a].party.size - items[b].party.size : items[b].party.size - items[a].party.size) || a - b;
  waiting.sort(importance);

  const sent = items.map((item) => (item.keepsTable ? item.sent : null));
  let answer = sent;
  const total = (assignment: (number[] | null)[]) =>
    items.reduce((sum, item, i) => add(sum, costOf(item.party, assignment[i])), zero);
  const repairSteps = Math.min(REPAIR_STEPS, Math.floor(steps / 2 / Math.max(1, waiting.length)));
  for (const i of waiting) {
    for (let moves = 0; moves <= items.length; moves++) {
      const found = search(answer, [i], repairSteps, total(answer), moves);
      if (found.best) answer = found.best;
      if (found.best || found.complete || left <= steps / 2) break;
      if (moves >= 4) break;
    }
  }

  const whole = search(sent, waiting, left, total(answer));
  if (whole.best) answer = whole.best;

  const result = new Map<string, string[]>();
  for (const party of parties) if (party.fixed) result.set(party.ref, [...party.tables]);
  for (const [i, item] of items.entries()) result.set(item.party.ref, (answer[i] ?? []).flatMap((t) => members[t]).sort());
  return { tables: result, complete: whole.complete };
}
