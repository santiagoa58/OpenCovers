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

/** The first free place of the plan, row by row, so that new tables do not land on one another (as the app's own form does). */
export function freePlace(taken: { posX?: unknown; posY?: unknown }[]): { x: number; y: number } {
  for (let cell = 0; ; cell++) {
    const x = 60 + (cell % 5) * 120;
    const y = 60 + Math.floor(cell / 5) * 120;
    if (!taken.some((table) => Math.abs(Number(table.posX) - x) < 80 && Math.abs(Number(table.posY) - y) < 80)) return { x, y };
  }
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
