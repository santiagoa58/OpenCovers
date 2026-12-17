import type { Table } from "@/lib/api";
import type { NewParty, PlanRow } from "@/lib/seating-draft";

/** The fields a model may say it could not read with confidence. */
export type ListField = "name" | "guests" | "time" | "tableNames" | "stayMinutes" | "note";

/** A list of parties as the assistant read it. Nothing in it has been checked yet. */
export interface GuestList {
  rows: {
    /** The line as it appears on the list. */
    asWritten: string;
    name: string;
    guests: number | null;
    time: string | null;
    tableNames?: string[];
    stayMinutes?: number;
    note?: string;
    unsure?: ListField[];
  }[];
  /** The day the list itself states. */
  date?: string;
  /** How long every party stays, when the list or the person says it for all of them. */
  stayMinutes?: number;
  /** Lines that are not parties. */
  skipped?: string[];
}

/** One row of the table a person checks before anything joins the plan. */
export interface ListRow {
  key: string;
  include: boolean;
  asWritten: string;
  name: string;
  guests: number | null;
  time: string;
  tables: string[];
  stay: number | null;
  note: string;
  /** Read without confidence, and not corrected yet. What was not read at all is missing instead. */
  check: ListField[];
  /** Table names of the list that are no table of the restaurant. */
  unknownTables: string[];
  /** A party with this name, time and size is in the plan already. */
  known: boolean;
  /** The time of an earlier line of the list with the same name and size: the party may be listed twice. */
  twiceAt: string | null;
}

const plain = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, " ");

/** The tables a list names. A name that fits none, or more than one, is left for the person to settle. */
export function matchTables(names: string[], tables: Table[]): { ids: string[]; unknown: string[] } {
  const ids = new Set<string>();
  const unknown: string[] = [];
  for (const name of names) {
    const found = tables.filter((table) => plain(table.name) === plain(name));
    if (found.length === 1 && found[0]) ids.add(found[0].id);
    else unknown.push(name);
  }
  return { ids: [...ids], unknown };
}

type ListedRow = GuestList["rows"][number];
/** Two lines that may be one party: the same number of guests, and the same name or the same note (a room number). */
const sameParty = (a: ListedRow, b: ListedRow) =>
  a.guests === b.guests &&
  ((a.name.trim() !== "" && plain(a.name) === plain(b.name)) || (a.note?.trim() && plain(a.note) === plain(b.note ?? "")));

/** The time of an earlier line that may be the same party, or null. Empty for an earlier line with no time. */
function earlierTwin(list: GuestList, index: number): string | null {
  const read = list.rows[index];
  if (!read) return null;
  const twin = list.rows.slice(0, index).find((other) => sameParty(other, read));
  return twin ? (twin.time ?? "") : null;
}

export function listRows(list: GuestList, tables: Table[], plan: PlanRow[]): ListRow[] {
  return list.rows.map((read, index) => {
    const { ids, unknown } = matchTables(read.tableNames ?? [], tables);
    const known = plan.some(
      (row) => read.name.trim() !== "" && plain(row.name) === plain(read.name) && row.time === read.time && row.partySize === read.guests,
    );
    return {
      key: String(index),
      include: !known,
      asWritten: read.asWritten,
      name: read.name,
      guests: read.guests,
      time: read.time ?? "",
      tables: ids,
      stay: read.stayMinutes ?? list.stayMinutes ?? null,
      note: read.note ?? "",
      check: (read.unsure ?? []).filter((field) => !(field === "guests" && read.guests === null) && !(field === "time" && read.time === null)),
      unknownTables: unknown,
      known,
      twiceAt: earlierTwin(list, index),
    };
  });
}

/** A party cannot join the plan without these two. */
export const missingIn = (row: ListRow): ("guests" | "time")[] => [
  ...(row.guests === null || !Number.isInteger(row.guests) || row.guests < 1 ? ["guests" as const] : []),
  ...(row.time === "" ? ["time" as const] : []),
];

/** The checked rows as parties of the plan. A table the list names was chosen by a person, so it is kept. */
export const listParties = (rows: ListRow[]): NewParty[] =>
  rows
    .filter((row) => row.include && missingIn(row).length === 0)
    .map((row) => ({
      clientId: crypto.randomUUID(),
      name: row.name.trim(),
      ...(row.note.trim() ? { note: row.note.trim() } : {}),
      time: row.time,
      partySize: row.guests ?? 1,
      ...(row.stay === null ? {} : { stay: row.stay }),
      tables: row.tables,
      ...(row.tables.length ? { pinned: true as const } : {}),
    }));
