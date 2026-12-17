import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { fail } from "./tool-support";
import type { VenueApi } from "./venue-api";
import { list, record } from "./views";

export const pick = (value: unknown, names: readonly string[]): Record<string, unknown> => {
  const from = record(value);
  return Object.fromEntries(names.filter((name) => from[name] !== undefined).map((name) => [name, from[name]]));
};
export const fieldsOf = (schema: z.ZodObject) => Object.keys(schema.shape);
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The API leaves out a party size without a limit. It is said here, or Undo would keep the limit that was added. */
export const hoursView = (value: unknown) => ({
  minPartySize: null,
  maxPartySize: null,
  ...pick(value, ["name", "openStart", "openEnd", "days", "minPartySize", "maxPartySize"]),
});
export const tableFields = ["id", "name", "seats", "zone", "shape", "posX", "posY", "rotation"];

/** What a write changed. `before` is left out when it changed nothing. */
export function changeOf(before: Record<string, unknown> | null, now: Record<string, unknown>) {
  return { ok: true as const, ...(isDeepStrictEqual(before, now) ? {} : { before }), now };
}
/** What was to be removed is not there: it is what the person wanted, and there is nothing to put back. */
export const alreadyRemoved = { ok: true as const, alreadyRemoved: true as const };

type Taken = { posX?: unknown; posY?: unknown };
type Place = { x: number; y: number };

// The grid of the plan the app's own form fills too: a place every 120, and a table is 80 wide.
const PITCH = 120;
const ORIGIN = 60;
const TABLE_SIZE = 80;
const PER_ROW = 5;

const cellAt = (column: number, row: number): Place => ({ x: ORIGIN + column * PITCH, y: ORIGIN + row * PITCH });
const isFree = (taken: Taken[], at: Place) =>
  !taken.some((table) => Math.abs(Number(table.posX) - at.x) < TABLE_SIZE && Math.abs(Number(table.posY) - at.y) < TABLE_SIZE);

/** The first free place of the plan, row by row, so that new tables do not land on one another (as the app's own form does). */
export function freePlace(taken: Taken[]): Place {
  for (let cell = 0; ; cell++) {
    const at = cellAt(cell % PER_ROW, Math.floor(cell / PER_ROW));
    if (isFree(taken, at)) return at;
  }
}

/** The place `origin`, or the first one to its right that no table of `standing` is on: tables put at one place stand side by side. */
export function placeBeside(origin: Place, standing: Taken[]): Place {
  for (let step = 0; ; step++) {
    const at = { x: origin.x + step * PITCH, y: origin.y };
    if (isFree(standing, at)) return at;
  }
}

/** `count` tables as one block of rows, with the columns as even as they can be, on the first free rows from `from` down. */
function freeBlock(taken: Taken[], from: number, count: number) {
  const rows = Math.ceil(count / PER_ROW);
  const columns = Math.ceil(count / rows);
  const spots = (top: number) => Array.from({ length: count }, (_, index) => cellAt(index % columns, top + Math.floor(index / columns)));
  let top = from;
  while (!spots(top).every((spot) => isFree(taken, spot))) top++;
  return { spots: spots(top), after: top + rows };
}

/**
 * A free place for each new table, in the order of `areas` (the area of each one). The tables of one area stand
 * together in rows, side by side, and each area is a block of its own with an empty row between them, so that the
 * seating plan can tell which tables are next to each other.
 */
export function placeInAreas(taken: Taken[], areas: string[]): Place[] {
  const groups = new Map<string, number[]>();
  areas.forEach((area, index) => {
    const key = area.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  const standing = [...taken];
  const placed: { index: number; place: Place }[] = [];
  let from = 0;
  for (const members of groups.values()) {
    const block = freeBlock(standing, from, members.length);
    members.forEach((index, order) => {
      const place = block.spots[order] ?? freePlace(standing);
      standing.push({ posX: place.x, posY: place.y });
      placed.push({ index, place });
    });
    from = block.after + 1;
  }
  return placed.sort((a, b) => a.index - b.index).map((one) => one.place);
}

/** A code for a new table, made from its name and not used by another. */
export function tableCode(name: string, taken: string[]): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "table";
  let code = base;
  for (let n = 2; taken.includes(code); n++) code = `${base}-${n}`;
  return code;
}

/** A member without the address. Someone may have signed up with their address as their name. */
export const memberView = (row: Record<string, unknown>) => ({
  userId: String(row.userId ?? ""),
  name: String(row.name ?? "").split("@")[0],
  role: String(row.role ?? ""),
});


export async function rowsOf(api: VenueApi, path: string, key: string): Promise<Record<string, unknown>[] | { code: string }> {
  const answer = await api.get(path);
  return answer.ok ? list(record(answer.data)[key]).map(record) : { code: answer.code };
}

/** Change some of the settings of one route, and answer what those settings were. */
export async function updateSettings(api: VenueApi, path: string, toolCallId: string, input: Record<string, unknown>) {
  const current = await api.get(path);
  if (!current.ok) return fail(current.code);
  const names = Object.keys(input).filter((name) => input[name] !== undefined);
  const answer = await api.put(path, toolCallId, input);
  if (!answer.ok) return fail(answer.code);
  // Booking lengths are left out of the settings when the restaurant has none of its own.
  const settings = (data: unknown) => ({
    ...pick(data, names),
    ...(names.includes("turnTimes") ? { turnTimes: list(record(data).turnTimes) } : {}),
  });
  return changeOf(settings(current.data), settings(answer.data));
}
