import { tool } from "ai";
import { z } from "zod";
import type { SetupEnv } from "./setup-env";
import type { VenueApi } from "./venue-api";
import { pick, placeInAreas, rowsOf, same, tableCode, tableFields } from "./setup-helpers";
import { fail, segment } from "./tool-support";
import { list, record } from "./views";

/**
 * The most tables one call adds. The API has no limit of its own on the tables of a restaurant, so this one is the
 * assistant's: one approval card has to stay something a person can read, and each table is two writes, one after the
 * other. A hundred covers a whole restaurant; a bigger room is two calls.
 */
export const MAX_TABLES_PER_CALL = 100;

type TableRow = Record<string, unknown>;
type NewTable = { name: string; seats: number; zone?: string; shape?: string };

const newTable = z.object({
  name: z.string().trim().min(1).max(100),
  seats: z.number().int().min(1).max(500),
  zone: z.string().trim().max(100).optional().describe("Area of the restaurant, such as Main or Patio. Tables of one area are put next to each other"),
  shape: z.enum(["round", "oval", "square", "rectangle", "long"]).optional(),
});

const distinctNames = (tables: NewTable[]) => new Set(tables.map((table) => table.name.toLowerCase())).size === tables.length;

/** A table of the same name that is there already is the one asked for when it has what was asked, and nothing is left to add. */
const asAsked = (twin: TableRow, input: NewTable) =>
  !twin.layoutOnly && Object.entries(input).every(([name, value]) => value === undefined || twin[name] === value);

/** What of the call is new, and what is there already as it was asked. A name taken by a different table refuses the whole call. */
function sortOut(all: TableRow[], asked: NewTable[]) {
  const fresh: NewTable[] = [];
  const there: TableRow[] = [];
  for (const input of asked) {
    const twin = all.find((row) => same(String(row.name), input.name));
    if (!twin) fresh.push(input);
    else if (asAsked(twin, input)) there.push(twin);
    else return { ok: false as const, code: "table_name_taken" };
  }
  return { ok: true as const, fresh, there };
}

/** One new table, then its place on the plan. Answers the API's code when either was refused. */
async function writeOne(api: VenueApi, toolCallId: string, table: Record<string, unknown>, place: { x: number; y: number }) {
  const key = `${toolCallId}:${String(table.id)}`;
  const written = await api.post("/tables", key, table);
  if (!written.ok) return { ok: false as const, code: written.code };
  const moved = await api.patch(`/tables/${segment(String(table.id))}`, key, { ...place, rotation: 0 });
  return moved.ok ? { ok: true as const, tables: list(record(moved.data).tables).map(record) } : { ok: false as const, code: moved.code };
}

/** The API has no batch to roll back, so a call that stops halfway takes the tables it added away again. */
async function takeBack(api: VenueApi, toolCallId: string, ids: string[]) {
  for (const id of ids) await api.delete(`/tables/${segment(id)}`, `${toolCallId}:${id}:back`);
}

async function addAll(api: VenueApi, toolCallId: string, all: TableRow[], fresh: NewTable[]) {
  const ids: string[] = [];
  for (const input of fresh) ids.push(tableCode(input.name, [...all.map((row) => String(row.id)), ...ids]));
  const places = placeInAreas(all, fresh.map((input) => input.zone ?? ""));
  const added: string[] = [];
  let latest: TableRow[] = [];
  for (const [index, input] of fresh.entries()) {
    const id = ids[index] ?? "";
    const written = await writeOne(api, toolCallId, { id, ...input }, places[index] ?? { x: 60, y: 60 });
    if (!written.ok) {
      await takeBack(api, toolCallId, [...added, id]);
      return fail(written.code);
    }
    added.push(id);
    latest = written.tables;
  }
  return { added: latest.filter((row) => added.includes(String(row.id))).map((row) => pick(row, tableFields)) };
}

export function addTablesTool({ api }: SetupEnv) {
  return tool({
    description:
      "Add several tables to the normal floor plan for good, in one call and so one approval, for example every table of an area. Use it whenever the person names more than one new table; saveTable is for one. Each table needs a name and its seats. Tables of the same `zone` are placed next to each other in rows, each on a free place of the floor plan. All of them are added or none, and a name that is taken by a table with other seats, zone or shape refuses the whole call. The person approves it in the app before it is applied.",
    inputSchema: z.object({
      tables: z.array(newTable).min(1).max(MAX_TABLES_PER_CALL).refine(distinctNames, { message: "Every table needs a different name" }),
    }),
    execute: async ({ tables }, { toolCallId }) => {
      const all = await rowsOf(api, "/tables", "tables");
      if ("code" in all) return fail(all.code);
      const sorted = sortOut(all, tables);
      if (!sorted.ok) return fail(sorted.code);
      const alreadyThere = sorted.there.map((row) => pick(row, tableFields));
      if (sorted.fresh.length === 0) return { ok: true as const, added: [], alreadyThere };
      const written = await addAll(api, toolCallId, all, sorted.fresh);
      return "code" in written ? written : { ok: true as const, ...written, alreadyThere };
    },
  });
}
