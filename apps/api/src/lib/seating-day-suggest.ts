import type { Unit } from "./layout-room";
import type { Entry } from "./seating-check-types";
import type { DayRoom } from "./seating-fixes";
import { type SeatingRulesInput, seatingRulesFor } from "./seating-rules";
import { type LeftOut, type RuledSuggestion, type SeatingRules, suggestWithRules } from "./seating-share";
import type { SeatFirst, Taken } from "./seating-suggest";

const MINUTE = 60_000;

/** What the person asks the suggestion of one day to follow. */
export interface DayAsk {
  seatFirst: SeatFirst;
  rules: SeatingRulesInput;
}

/** Offered, never applied: seating the smallest parties that arrive together at one table, and what it would do (ADR-0035). */
export interface ShareOption {
  /** Parties of at most this many guests would share: 1 is people coming alone. */
  upTo: number;
  /** How many parties that is, and their guests. */
  parties: number;
  guests: number;
  /** The tables they would use between them, where each now needs one of its own. */
  tables: number;
  /** Parties still without a table then. */
  unseated: number;
}

export interface DaySuggestion extends RuledSuggestion {
  shorterVisits: { minutes: number; shortened: number; unseated: number } | null;
  shareOption: ShareOption | null;
}

/**
 * Tables for everyone, out of what the layouts offer each visit, under the person's instructions, and the offers that
 * would seat who is left: each offer is worked out only when someone is left, by solves of the same model.
 */
export function suggestDay(room: DayRoom, entries: Entry[], taken: Taken[], ask: DayAsk): DaySuggestion {
  const rules = rulesOf(room, entries, ask.rules);
  const found = suggestAs(room, entries, taken, ask.seatFirst, rules);
  return {
    ...found,
    shorterVisits: shorterVisits(room, entries, taken, ask.seatFirst, rules, found.tables),
    shareOption: shareOption(room, entries, taken, ask, found.tables),
  };
}

const rulesOf = (room: DayRoom, entries: Entry[], input: SeatingRulesInput) =>
  seatingRulesFor(input, new Map(entries.filter((entry) => entry.joinable).map((entry) => [entry.ref, entry.size])), room.layout);

const STEP = 15 * MINUTE;

/** Parties free to move that a suggestion leaves without a table. */
const free = (entry: Entry) => !entry.seated && !entry.pinned;
const unseated = (entries: Entry[], tables: Map<string, string[]>) => entries.filter((entry) => free(entry) && !tables.get(entry.ref)?.length).length;

/** The parties the plan adds that a suggestion leaves without a table. */
const leftOut = (entries: Entry[], tables: Map<string, string[]>) => unseated(entries.filter((entry) => "clientId" in entry.key), tables);

/**
 * One visit for every party the plan adds, shorter than theirs, that seats more of them: the longest such, in quarter
 * hours, down to half of the longest visit they have, which is as much as a fix ever asks anyone to give up. Only
 * worked out to be offered: the suggestion itself keeps every visit as it is.
 */
function shorterVisits(room: DayRoom, entries: Entry[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules, tables: Map<string, string[]>) {
  const before = leftOut(entries, tables);
  if (before === 0) return null;
  const added = entries.filter((entry) => "clientId" in entry.key);
  const longest = Math.max(...added.map((entry) => entry.end - entry.start));
  // From the longest visit shorter than the longest one down to half of it, in quarter hours.
  const visits: number[] = [];
  for (let visit = Math.floor((longest - 1) / STEP) * STEP; visit >= Math.max(STEP, longest / 2); visit -= STEP) visits.push(visit);
  const unseatedWith = (visit: number) => {
    const cut = entries.map((entry) => ("clientId" in entry.key ? { ...entry, end: Math.min(entry.end, entry.start + visit) } : entry));
    return leftOut(cut, suggestAs(room, cut, taken, seatFirst, rules).tables);
  };
  // The shortest visit seats the most. When even it seats nobody more, there is nothing to offer; else the longest visit
  // that seats as many, found by halving (a shorter visit never leaves more parties without a table).
  const shortest = visits.at(-1);
  if (shortest === undefined) return null;
  const fewest = unseatedWith(shortest);
  if (fewest >= before) return null;
  let low = 0;
  let high = visits.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (unseatedWith(visits[middle] ?? shortest) <= fewest) high = middle;
    else low = middle + 1;
  }
  const minutes = visits[low] ?? shortest;
  return { minutes: minutes / MINUTE, shortened: added.filter((entry) => entry.end - entry.start > minutes).length, unseated: fewest };
}

/**
 * When parties are left without a table and the instructions do not let every small party share yet: the smallest
 * size of party that, sharing, seats everyone, else the one that seats the most, with what it would do. The sizes tried
 * are those of the parties that may be joined, below `firstFrom`: parties of `firstFrom` and more are the larger ones
 * that get tables first (ADR-0035), never asked to squeeze together. One solve per size tried, smallest first.
 */
function shareOption(room: DayRoom, entries: Entry[], taken: Taken[], ask: DayAsk, tables: Map<string, string[]>): ShareOption | null {
  const before = unseated(entries, tables);
  const { shareUpTo, firstFrom } = ask.rules;
  if (before === 0 || shareUpTo === "any") return null;
  const sizes = [...new Set(entries.filter((entry) => free(entry) && entry.joinable).map((entry) => entry.size))]
    .filter((size) => size < firstFrom && (shareUpTo === undefined || size > shareUpTo))
    .sort((a, b) => a - b);
  let best: ShareOption | null = null;
  for (const upTo of sizes) {
    const trial = suggestAs(room, entries, taken, ask.seatFirst, rulesOf(room, entries, { ...ask.rules, shareUpTo: upTo }));
    const left = unseated(entries, trial.tables);
    if (left >= before || (best && left >= best.unseated)) continue;
    const sharing = entries.filter((entry) => free(entry) && entry.joinable && entry.size <= upTo);
    const used = new Set(sharing.flatMap((entry) => trial.tables.get(entry.ref) ?? []));
    const guests = sharing.reduce((sum, entry) => sum + entry.size, 0);
    best = { upTo, parties: sharing.length, guests, tables: used.size, unseated: left };
    if (left === 0) break;
  }
  return best;
}

/**
 * One solve of the model for the day. A party whose area the layout closed tables of (ADR-0032) may be given a table
 * elsewhere, at a cost that comes right after who is left without a table: it sits outside its area only when that
 * seats more.
 */
function suggestAs(room: DayRoom, entries: Entry[], taken: Taken[], seatFirst: SeatFirst, rules: SeatingRules): RuledSuggestion {
  const units = new Map<string, Unit>();
  const parties = entries.map((entry) => ({
    ...entry,
    // TODO(seating): `fixed` removes seated and pinned parties from every circle, so they are never joined by the search
    // (see seating-share.ts). Joining a kept party with another needs its own direct operation.
    fixed: entry.seated || entry.pinned,
    anywhere: room.zoneShrinks(entry),
    units: room.layout.unitsDuring(new Date(entry.start), new Date(entry.end)).map((unit) => {
      // A join can have other seats under another layout, and is then another choice.
      const id = (units.get(unit.id)?.seats ?? unit.seats) === unit.seats ? unit.id : `${unit.id} ${unit.seats}`;
      units.set(id, { ...unit, id });
      return id;
    }),
  }));
  return suggestWithRules(parties, [...units.values()], taken, seatFirst, rules);
}

/** What the answer says about the suggestion besides the tables. */
export function suggestionOf(found: DaySuggestion, entries: Entry[]) {
  const shared = entries.filter((entry) => found.shared.has(entry.ref));
  const tables = [...new Set(shared.flatMap((entry) => found.tables.get(entry.ref) ?? []))].sort();
  return {
    shorterVisits: found.shorterVisits,
    sharing: shared.length ? { parties: shared.length, guests: shared.reduce((sum, entry) => sum + entry.size, 0), tables } : null,
    // TODO(seating): a party left out as `full` carries only its reason. Nothing says what it needs (guests and the time
    // span it would hold), so the person cannot tell what to free or add. Return `partySize`, start and end with it.
    leftOut: entries.flatMap((entry) => {
      const reason: LeftOut | undefined = found.why.get(entry.ref);
      return reason ? [{ ...entry.key, reason }] : [];
    }),
    shareOption: found.shareOption,
  };
}
