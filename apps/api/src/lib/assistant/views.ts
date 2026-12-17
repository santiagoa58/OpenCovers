import { localDateTime } from "../time";
// What the model is shown of the venue's data (ADR-0027). Each view names its fields one by one, so a field added
// to the HTTP API later (a contact, a consent, a guest id) stays out until someone adds it here on purpose.

export interface TableRef {
  id: string;
  name: string;
}

export interface TableView extends TableRef {
  seats: number;
  zone?: string;
  /** In the room only while a floor layout puts it out. */
  extra?: true;
}

export interface ReservationView {
  id: string;
  date: string;
  time: string;
  partySize: number;
  status: string;
  guestName?: string;
  tables: TableRef[];
  service?: string;
  zone?: string;
  note?: string;
  durationMinutes?: number;
  /** The day it was made, in the venue's time zone. */
  madeOn?: string;
}

export interface WaitlistView {
  id: string;
  partySize: number;
  guestName?: string;
  zone?: string;
  waitingSince: string;
  date?: string;
}

type Raw = Record<string, unknown>;

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const number = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);
export const record = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function tableView(raw: unknown): TableView {
  const table = record(raw);
  return {
    id: String(table.id ?? ""),
    name: text(table.name) ?? String(table.id ?? ""),
    seats: number(table.seats) ?? 0,
    zone: text(table.zone),
    ...(table.layoutOnly === true ? { extra: true as const } : {}),
  };
}

/** What the layout on at that time does to a table: the API marks it on the rows of a date and time. */
export function layoutMark(raw: unknown, tables: readonly TableRef[]): { closed?: true; joinedWith?: string[]; seatsTogether?: number; until?: string } {
  const row = record(raw);
  const unavailable = record(row.unavailable);
  const joined = record(row.joined);
  const id = String(row.id ?? "");
  const others = list(joined.tables).filter((table) => table !== id);
  return {
    ...(row.closed === true || unavailable.reason === "closed" ? { closed: true as const } : {}),
    ...(others.length ? { joinedWith: others.map((other) => tables.find((table) => table.id === other)?.name ?? String(other)), seatsTogether: number(joined.seats) } : {}),
    ...(typeof unavailable.until === "string" ? { until: unavailable.until } : {}),
  };
}

/** A reservation without the guest's contact, consent, guest id or anything else that identifies them beyond a name. */
export function reservationView(raw: unknown, tables: readonly TableRef[], timezone?: string): ReservationView {
  const reservation = record(raw);
  const names = new Map(tables.map((table) => [table.id, table.name]));
  return {
    id: String(reservation.id ?? ""),
    date: String(reservation.date ?? ""),
    time: String(reservation.time ?? ""),
    partySize: number(reservation.partySize) ?? 0,
    status: String(reservation.status ?? ""),
    guestName: text(record(reservation.guest).name),
    tables: list(reservation.tables).map((id) => ({ id: String(id), name: names.get(String(id)) ?? String(id) })),
    service: text(reservation.service),
    zone: text(reservation.zone),
    note: text(reservation.commentary),
    durationMinutes: number(reservation.durationMinutes),
    madeOn: typeof reservation.createdAt === "string" ? localDateTime(new Date(reservation.createdAt), timezone).date : undefined,
  };
}

export function waitlistView(raw: unknown): WaitlistView {
  const entry = record(raw);
  return {
    id: String(entry.id ?? ""),
    partySize: number(entry.partySize) ?? 0,
    guestName: text(entry.guestName),
    zone: text(entry.zone),
    waitingSince: String(entry.createdAt ?? ""),
    date: text(entry.date),
  };
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const words = (value: string) => fold(value).split(/[^a-z0-9]+/).filter(Boolean);

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min((row[j - 1] ?? 0) + 1, (previous[j] ?? 0) + 1, (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

/**
 * Whether `query` names this guest, loosely: every word of the query is in the name, starts one of its words, or
 * is a typo away from one ("Patell" finds "Patel", "jose" finds "José García").
 */
export function nameMatches(query: string, name: string | undefined): boolean {
  if (!name) return false;
  const asked = words(query);
  const have = words(name);
  if (asked.length === 0) return false;
  return asked.every((word) =>
    have.some(
      (candidate) =>
        candidate.startsWith(word) ||
        (word.length >= 3 && candidate.includes(word)) ||
        (word.length >= 4 && distance(word, candidate) <= (word.length >= 7 ? 2 : 1)),
    ),
  );
}
