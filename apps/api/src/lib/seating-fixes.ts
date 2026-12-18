import { joinTables, pickTables } from "./table-pick";
import { type LayoutRoom, NO_CHANGES, type Unit } from "./layout-room";
import type { Taken } from "./seating-suggest";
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
/** The fewest tables and joins of `units` that seat `size`. */
function pickUnits(units: Unit[], size: number): Unit[] | null {
  const picked = pickTables(units, size);
  return picked && units.filter((unit) => picked.includes(unit.id));
}
const tablesOf = (units: Unit[]) => units.flatMap((unit) => unit.members).sort();
const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Answers "which tables could this party have" for a day as the plan leaves it. */
export class DayRoom {
  private readonly holds = new Map<string, (Span & { ref: string | null })[]>();

  constructor(
    readonly layout: LayoutRoom,
    readonly parties: DayParty[],
    taken: Taken[],
  ) {
    for (const table of layout.book.tables) this.holds.set(table.id, []);
    for (const hold of taken) this.holds.get(hold.tableId)?.push({ ...hold, ref: null });
    for (const party of parties) {
      for (const id of party.tables) this.holds.get(id)?.push({ start: party.start, end: party.end, ref: party.ref });
    }
  }

  /** What holds a table during `span`, leaving out the parties in `except`. */
  holders(tableId: string, span: Span, except: readonly string[]) {
    return (this.holds.get(tableId) ?? []).filter((hold) => overlaps(hold, span) && !(hold.ref !== null && except.includes(hold.ref)));
  }

  /** Where every table of the floor stands, so a table between two others keeps them apart. */
  // TODO(seating): these boxes are the normal plan's, but the units a fix joins come from `unitsDuring`, whose boxes are
  // other objects when a layout is on. `standTogether` skips the two tables by identity, so it counts each as lying
  // between them and a join of tables that stand a little apart is never offered. Compare by table, not by object.
  get boxes() {
    return this.layout.unitsWith(NO_CHANGES).flatMap((unit) => unit.boxes ?? []);
  }

  /** What the layouts on during `span` offer, in the area the party asked for. */
  allowed(party: DayParty, span: Span): Unit[] {
    return this.layout.unitsDuring(new Date(span.start), new Date(span.end)).filter((unit) => party.zone === "" || unit.zone === party.zone);
  }

  free(party: DayParty, span: Span, except: readonly string[]): Unit[] {
    return this.allowed(party, span).filter((unit) => unit.members.every((id) => this.holders(id, span, except).length === 0));
  }

  /** The party's own tables when they exist, are offered during `span` and seat it, else none. */
  ownTables(party: DayParty, span: Span): string[] {
    return (this.layout.seatsDuring(party.tables, new Date(span.start), new Date(span.end)) ?? 0) >= party.size ? party.tables : [];
  }

  /** Whether the layout takes tables away from the area the party asked for. Then it may be given one elsewhere. */
  zoneShrinks(party: { zone: string; start: number; end: number }): boolean {
    if (party.zone === "") return false;
    const offered = new Set(this.layout.unitsDuring(new Date(party.start), new Date(party.end)).flatMap((unit) => unit.members));
    return this.layout.book.tables.some((table) => !table.layoutOnly && table.zone === party.zone && !offered.has(table.id));
  }
}

/**
 * What would settle a problem of `party`, the least disturbing first: another table, joined tables, moving one other
 * party, a shorter stay, and only then another time. A kind that does not help is left out. `slots` are the arrival
 * times this party could have.
 */
export function fixesFor(room: DayRoom, party: DayParty, slots: Slot[]): Fix[] {
  const fixes = fixesIn(room, party, slots);
  const seated = fixes.some((fix) => fix.kind !== "stay" && fix.kind !== "time");
  if (seated || !room.zoneShrinks(party)) return fixes;
  // The layout closed tables of its area, so a table somewhere else comes before another time there (ADR-0032).
  const elsewhere = fixesIn(room, { ...party, zone: "" }, []).filter((fix) => fix.kind !== "stay");
  return [...elsewhere, ...fixes];
}

/**
 * The ways out, in the order a host would try them: a free table, moving one other party, tables pushed together,
 * another time, and last a shorter stay, which no fix offers before every way that keeps everyone's visit whole.
 */
function fixesIn(room: DayRoom, party: DayParty, slots: Slot[]): Fix[] {
  const own = room.ownTables(party, party);
  const fixes: Fix[] = [];
  // A party that is already at its table stays there; only someone else, or its own stay, can give way.
  if (!party.seated) fixes.push(...placesNow(room, party), ...otherTimes(room, party, slots));
  const stay = shorterStay(room, party, own);
  if (stay) fixes.push(stay);
  return fixes;
}

/** A free table; else one other party moved to free one, and tables of one area pushed together. */
function placesNow(room: DayRoom, party: DayParty): Fix[] {
  const free = room.free(party, party, [party.ref]);
  const picked = pickUnits(free, party.size);
  if (picked) return [{ kind: "table", edits: [{ ref: party.ref, tables: tablesOf(picked) }] }];
  const fixes: Fix[] = [];
  const move = moveOneOther(room, party);
  if (move) fixes.push(move);
  const joined = joinTables(free, party.size, room.boxes);
  if (joined) fixes.push({ kind: "join", edits: [{ ref: party.ref, tables: tablesOf(free.filter((unit) => joined.includes(unit.id))) }] });
  return fixes;
}

/** Frees a table by giving one other party, neither pinned nor seated, tables of its own elsewhere. */
function moveOneOther(room: DayRoom, party: DayParty): Fix | null {
  let best: { fix: Fix; tables: number; size: number } | null = null;
  for (const other of room.parties) {
    if (other.ref === party.ref || other.pinned || other.seated || other.tables.length === 0 || !overlaps(other, party)) continue;
    const here = pickUnits(room.free(party, party, [party.ref, other.ref]), party.size);
    if (!here) continue;
    const taken = tablesOf(here);
    const there = pickUnits(
      room.free(other, other, [party.ref, other.ref]).filter((unit) => !unit.members.some((id) => taken.includes(id))),
      other.size,
    );
    if (!there) continue;
    const tables = here.length + there.length;
    // The fewest tables in all, then the smallest party to disturb, then the earliest (the order of the day).
    if (best && (tables > best.tables || (tables === best.tables && other.size >= best.size))) continue;
    best = {
      tables,
      size: other.size,
      fix: { kind: "move", edits: [{ ref: other.ref, tables: tablesOf(there) }, { ref: party.ref, tables: taken }] },
    };
  }
  return best?.fix ?? null;
}

/** A shorter stay that makes the party fit, and by how much it cuts the stay it shortens. */
type Cut = { cut: number; fix: Fix };

/** Nobody is asked to give up more than half of their stay, nor to stay less than the shortest turn. */
const shortestStay = (stay: Span) => Math.max(TURN_MINUTES_MIN * MINUTE, (stay.end - stay.start) / 2);

/** The cuts that free one place: the party's own stay, ending when the next party needs it, or that of the one party before it. */
function cutsAt(room: DayRoom, party: DayParty, place: string[]): Cut[] {
  const tables = same(place, party.tables) ? {} : { tables: [...place].sort() };
  const holders = place.flatMap((id) => room.holders(id, party, [party.ref]));
  if (holders.length === 0) return [];
  const cuts: Cut[] = [];
  const next = Math.min(...holders.map((hold) => hold.start));
  const ownStay = Math.floor((next - party.start) / MINUTE) * MINUTE;
  if (ownStay >= shortestStay(party)) {
    const edits = [{ ref: party.ref, ...tables, durationMinutes: ownStay / MINUTE }];
    cuts.push({ cut: party.end - party.start - ownStay, fix: { kind: "stay", edits } });
  }
  const refs = new Set(holders.map((hold) => hold.ref));
  const before = refs.size === 1 ? room.parties.find((other) => refs.has(other.ref)) : undefined;
  // A party that sits, or that the person keeps at its table, keeps its visit whole for the sake of another.
  if (!before || before.seated || before.pinned || before.start >= party.start) return cuts;
  const theirStay = Math.floor((party.start - before.start) / MINUTE) * MINUTE;
  if (theirStay < shortestStay(before)) return cuts;
  const edits: FixEdit[] = [
    { ref: before.ref, durationMinutes: theirStay / MINUTE },
    ...(tables.tables ? [{ ref: party.ref, ...tables }] : []),
  ];
  cuts.push({ cut: before.end - before.start - theirStay, fix: { kind: "stay", edits } });
  return cuts;
}

/**
 * The smallest cut to one stay that makes the party fit: its own, ending when the next party needs the table, or
 * that of the party before it. Nobody is asked to give up more than half of their stay.
 */
function shorterStay(room: DayRoom, party: DayParty, own: string[]): Fix | null {
  const places = [
    ...(own.length ? [own] : []),
    ...(party.seated ? [] : room.allowed(party, party).filter((unit) => unit.seats >= party.size).map((unit) => unit.members)),
  ];
  let best: Cut | null = null;
  for (const candidate of places.flatMap((place) => cutsAt(room, party, place))) {
    if (!best || candidate.cut < best.cut) best = candidate;
  }
  return best?.fix ?? null;
}

/** The nearest earlier and the nearest later arrival that fits, at the party's own tables when they are free then. */
function otherTimes(room: DayRoom, party: DayParty, slots: Slot[]): Fix[] {
  const at = (slot: Slot): Fix | null => {
    const span = { start: slot.start, end: slot.start + party.end - party.start };
    const own = room.ownTables(party, span);
    const keeps = own.length > 0 && own.every((id) => room.holders(id, span, [party.ref]).length === 0);
    const picked = keeps ? null : pickUnits(room.free(party, span, [party.ref]), party.size);
    if (!keeps && !picked) return null;
    const tables = picked ? tablesOf(picked) : own;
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
