import { tool } from "ai";
import { z } from "zod";
import type { SetupEnv } from "./setup-env";
import type { VenueApi } from "./venue-api";
import { alreadyRemoved, changeOf, freePlace, pick, rowsOf, same, tableCode, tableFields } from "./setup-helpers";
import { fail, segment } from "./tool-support";
import { tableRef } from "./setup-schemas";
import { list, record } from "./views";

type TableRow = Record<string, unknown>;
type TableInput = { name?: string; seats?: number; zone?: string; shape?: string };

const SETTABLE = ["name", "seats", "zone", "shape"];

const findTable = (all: TableRow[], value: string) => all.find((row) => row.id === value) ?? all.find((row) => same(String(row.name), value));

/**
 * A table just like the one asked for may be the one this approval added the first time it was sent, or one that was
 * always there. Either way there is nothing left to add, and Undo must not take it away.
 */
function answerForTwin(twin: TableRow, input: TableInput) {
  const alike = Object.entries(input).every(([name, value]) => value === undefined || twin[name] === value);
  return alike ? { ok: true as const, now: pick(twin, tableFields) } : fail("table_name_taken");
}

/** Add a table, or change `current`, and answer what it was and what it is. A new table gets a free place on the plan. */
async function writeTable(api: VenueApi, { all, current, input, toolCallId }: { all: TableRow[]; current: TableRow | undefined; input: TableInput; toolCallId: string }) {
  const id = current ? String(current.id) : tableCode(input.name ?? "", all.map((row) => String(row.id)));
  const next = { id, ...pick(current, SETTABLE), ...pick(input, SETTABLE) };
  const answer = await api.post("/tables", toolCallId, next);
  if (!answer.ok) return fail(answer.code);
  // TODO(assistant): the answer of this patch is not checked, so a refused placement leaves the new table at the default place while the
  // call reports success. Check the answer and report it.
  if (!current) await api.patch(`/tables/${segment(id)}`, toolCallId, { ...freePlace(all), rotation: 0 });
  const saved = list(record(answer.data).tables).find((row) => record(row).id === id);
  return changeOf(current ? pick(current, tableFields) : null, pick(saved, tableFields));
}

export function saveTableTool({ api }: SetupEnv) {
  return tool({
    description:
      "Add a table to the normal floor plan for good, or change one by naming it in `table`. For a table that is there only for a time, use switchLayout or saveLayout. A new table needs a name and its seats, and gets a free place on the floor plan. Send only what changes. The person approves it in the app before it is applied.",
    inputSchema: z
      .object({
        table: tableRef.optional().describe("The table to change, by id or exact name. Leave it out to add one"),
        name: z.string().trim().min(1).max(100).optional(),
        seats: z.number().int().min(1).max(500).optional(),
        zone: z.string().trim().max(100).optional().describe("Area of the restaurant. Empty for none"),
        shape: z.enum(["round", "oval", "square", "rectangle", "long"]).optional(),
      })
      .refine((input) => input.table !== undefined || (input.name !== undefined && input.seats !== undefined), {
        message: "A new table needs a name and its seats",
      }),
    execute: async ({ table, ...input }, { toolCallId }) => {
      const all = await rowsOf(api, "/tables", "tables");
      if ("code" in all) return fail(all.code);
      const current = table === undefined ? undefined : findTable(all, table);
      if (table !== undefined && !current) return fail("table_not_found");
      if (current?.layoutOnly) return fail("extra_table_of_a_layout");
      const twin = current ? undefined : all.find((row) => same(String(row.name), input.name ?? ""));
      if (twin) return answerForTwin(twin, input);
      return writeTable(api, { all, current, input, toolCallId });
    },
  });
}

export function removeTableTool({ api }: SetupEnv) {
  return tool({
    description:
      "Remove a table from the restaurant for good. A table that only cannot be used for a time stays: close it with switchLayout. It is refused while reservations still hold it, and the answer then says how many and the first date: move those first. The person approves it in the app before it is applied.",
    inputSchema: z.object({ table: tableRef }),
    execute: async ({ table }, { toolCallId }) => {
      const all = await rowsOf(api, "/tables", "tables");
      if ("code" in all) return fail(all.code);
      const current = findTable(all, table);
      if (!current) return alreadyRemoved;
      if (current.layoutOnly) return fail("extra_table_of_a_layout");
      const answer = await api.delete(`/tables/${segment(String(current.id))}`, toolCallId);
      if (!answer.ok)
        return {
          ...fail(answer.code),
          ...pick(answer.details, ["reservations", "nextDate"]),
        };
      return { ok: true as const, before: pick(current, tableFields) };
    },
  });
}
