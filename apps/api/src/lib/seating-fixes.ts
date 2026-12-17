import { pickTables } from "./table-pick";
import type { SuggestTable, Taken } from "./seating-suggest";
import { TURN_MINUTES_MIN } from "./turn-times";

const MINUTE = 60_000;

/** A party of the plan where the plan puts it. */
export interface DayParty {
  ref: string;
  start: number;
  end: number;
  size: number;
  zone: string;
  tables: string[];
  seated: boolean;
  pinned: boolean;
}

export interface FixEdit {
  ref: string;
  tables?: string[];
  /** The new arrival, as the venue's clock shows it. */
  time?: string;
  durationMinutes?: number;
}
export type FixKind = "table" | "join" | "move" | "stay" | "time";
export interface Fix {
  kind: FixKind;
  edits: FixEdit[];
}

/** An arrival time the venue takes bookings for on the day of the plan. */
export interface Slot {
  time: string;
  start: number;
}

type Span = { start: number; end: number };
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Answers "which tables could this party have" for a day as the plan leaves it. */
export class DayRoom {
  private readonly holds = new Map<string, (Span & { ref: string | null })[]>();

  constructor(
    readonly tables: SuggestTable[],
    readonly parties: DayParty[],
    taken: Taken[],
  ) {
    for (const table of tables) this.holds.set(table.id, []);
    for (const hold of taken) this.holds.get(hold.tableId)?.push({ ...hold, ref: null });
    for (const party of parties) {
      for (const id of party.tables) this.holds.get(id)?.push({ start: party.start, end: party.end, ref: party.ref });
    }
  }

  /** What holds a table during `span`, leaving out the parties in `except`. */
  holders(tableId: string, span: Span, except: readonly string[]) {
    return this.holds.get(tableId)!.filter((hold) => overlaps(hold, span) && !(hold.ref !== null && except.includes(hold.ref)));
  }

  allowed(party: DayParty): SuggestTable[] {
    return this.tables.filter((table) => party.zone === "" || table.zone === party.zone);
  }

  free(party: DayParty, span: Span, except: readonly string[]): SuggestTable[] {
    return this.allowed(party).filter((table) => this.holders(table.id, span, except).length === 0);
  }

  /** The party's own tables when they still exist and seat it, else none. */
  ownTables(party: DayParty): string[] {
    const own = this.tables.filter((table) => party.tables.includes(table.id));
    return own.length === party.tables.length && own.reduce((sum, table) => sum + table.seats, 0) >= party.size ? party.tables : [];
  }
}

/**
 * What would settle a problem of `party`, the least disturbing first: another table, joined tables, moving one other
 * party, a shorter stay, and only then another time. A kind that does not help is left out. `slots` are the arrival
 * times this party could have.
 */
export function fixesFor(room: DayRoom, party: DayParty, slots: Slot[]): Fix[] {
  const own = room.ownTables(party);
  const fixes: Fix[] = [];
  // A party that is already at its table stays there; only someone else, or its own stay, can give way.
  if (!party.seated) {
    const picked = pickTables(room.free(party, party, [party.ref]), party.size);
    if (picked) fixes.push({ kind: picked.length === 1 ? "table" : "join", edits: [{ ref: party.ref, tables: picked.sort() }] });
    else {
      const move = moveOneOther(room, party);
      if (move) fixes.push(move);
    }
  }
  const stay = shorterStay(room, party, own);
  if (stay) fixes.push(stay);
  if (!party.seated) fixes.push(...otherTimes(room, party, own, slots));
  return fixes;
}

/** Frees a table by giving one other party, neither pinned nor seated, tables of its own elsewhere. */
function moveOneOther(room: DayRoom, party: DayParty): Fix | null {
  let best: { fix: Fix; tables: number; size: number } | null = null;
  for (const other of room.parties) {
    if (other.ref === party.ref || other.pinned || other.seated || other.tables.length === 0 || !overlaps(other, party)) continue;
    const here = pickTables(room.free(party, party, [party.ref, other.ref]), party.size);
    if (!here) continue;
    const there = pickTables(
      room.free(other, other, [party.ref, other.ref]).filter((table) => !here.includes(table.id)),
      other.size,
    );
    if (!there) continue;
    const tables = here.length + there.length;
    // The fewest tables in all, then the smallest party to disturb, then the earliest (the order of the day).
    if (best && (tables > best.tables || (tables === best.tables && other.size >= best.size))) continue;
    best = {
      tables,
      size: other.size,
      fix: { kind: "move", edits: [{ ref: other.ref, tables: there.sort() }, { ref: party.ref, tables: here.sort() }] },
    };
  }
  return best?.fix ?? null;
}

/**
 * The smallest cut to one stay that makes the party fit: its own, ending when the next party needs the table, or
 * that of the party before it. Nobody is asked to give up more than half of their stay.
 */
function shorterStay(room: DayRoom, party: DayParty, own: string[]): Fix | null {
  const shortest = (stay: Span) => Math.max(TURN_MINUTES_MIN * MINUTE, (stay.end - stay.start) / 2);
  const places = [
    ...(own.length ? [own] : []),
    ...(party.seated ? [] : room.allowed(party).filter((table) => table.seats >= party.size).map((table) => [table.id])),
  ];
  let best: { cut: number; fix: Fix } | null = null;
  const offer = (cut: number, edits: FixEdit[]) => {
    if (!best || cut < best.cut) best = { cut, fix: { kind: "stay", edits } };
  };
  for (const place of places) {
    const tables = same(place, party.tables) ? {} : { tables: [...place].sort() };
    const holders = place.flatMap((id) => room.holders(id, party, [party.ref]));
    if (holders.length === 0) continue;
    const next = Math.min(...holders.map((hold) => hold.start));
    const ownStay = Math.floor((next - party.start) / MINUTE) * MINUTE;
    if (ownStay >= shortest(party)) {
      offer(party.end - party.start - ownStay, [{ ref: party.ref, ...tables, durationMinutes: ownStay / MINUTE }]);
    }
    const refs = new Set(holders.map((hold) => hold.ref));
    const before = refs.size === 1 ? room.parties.find((other) => refs.has(other.ref)) : undefined;
    if (!before || before.seated || before.start >= party.start) continue;
    const theirStay = Math.floor((party.start - before.start) / MINUTE) * MINUTE;
    if (theirStay < shortest(before)) continue;
    offer(before.end - before.start - theirStay, [
      { ref: before.ref, durationMinutes: theirStay / MINUTE },
      ...(tables.tables ? [{ ref: party.ref, ...tables }] : []),
    ]);
  }
  return (best as { fix: Fix } | null)?.fix ?? null;
}

/** The nearest earlier and the nearest later arrival that fits, at the party's own tables when they are free then. */
function otherTimes(room: DayRoom, party: DayParty, own: string[], slots: Slot[]): Fix[] {
  const at = (slot: Slot): Fix | null => {
    const span = { start: slot.start, end: slot.start + party.end - party.start };
    const keeps = own.length > 0 && own.every((id) => room.holders(id, span, [party.ref]).length === 0);
    const tables = keeps ? own : pickTables(room.free(party, span, [party.ref]), party.size)?.sort();
    if (!tables) return null;
    return { kind: "time", edits: [{ ref: party.ref, time: slot.time, ...(same(tables, party.tables) ? {} : { tables }) }] };
  };
  const first = (candidates: Slot[]) => {
    for (const slot of candidates) {
      const fix = at(slot);
      if (fix) return [fix];
    }
    return [];
  };
  const ordered = [...slots].sort((a, b) => a.start - b.start);
  return [
    ...first(ordered.filter((slot) => slot.start < party.start).reverse()),
    ...first(ordered.filter((slot) => slot.start > party.start)),
  ];
}
