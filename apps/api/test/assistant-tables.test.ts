import { sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { setAssistantModel } from "../src/lib/assistant/model";
import { addTablesTool, MAX_TABLES_PER_CALL } from "../src/lib/assistant/setup-tables-add";
import type { VenueAnswer, VenueApi } from "../src/lib/assistant/venue-api";
import { ADMIN_TOOLS, WRITE_TOOLS } from "../src/lib/assistant/tools";
import type { TableListBody } from "./api-body";
import { chat, decide, scripted, toolParts, userMessage } from "./assistant-helpers";
import { layoutVenue } from "./layout-helpers";
import { must } from "./must";

type Venue = Awaited<ReturnType<typeof layoutVenue>>;
type Table = TableListBody["tables"][number];

/** What addTables answers once it ran. */
interface Answer {
  ok: boolean;
  code?: string;
  added?: Table[];
  alreadyThere?: Table[];
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

const tablesOf = async (v: Venue) => (await v.send<TableListBody>("GET", "/tables")).body.tables;

/** The model calls addTables, the person sees one card and approves it. `times` approvals are sent, as the app does when an answer is lost. */
async function approved(v: Venue, tables: object[], times = 1) {
  const admin = await v.staff("admin", "Owner");
  setAssistantModel(scripted([{ tool: "addTables", input: { tables }, id: `call-${crypto.randomUUID()}` }], { text: "Done." }));
  const asked = await chat(admin, v.id, [userMessage("add the tables")]);
  const cards = toolParts(asked.assistant);
  const outputs: Answer[] = [];
  for (let sent = 0; sent < times; sent++) {
    const done = await chat(admin, v.id, decide(asked.messages, true));
    outputs.push(toolParts(done.assistant)[0]?.output as Answer);
  }
  return { cards, outputs, output: outputs[0] as Answer };
}

const numbered = (prefix: string, count: number, seats: number, zone: string) =>
  Array.from({ length: count }, (_, index) => ({ name: `${prefix}${index + 1}`, seats, zone }));

describe("addTables", () => {
  it("is a write tool of the admin, and the whole batch waits on one card", async () => {
    expect(WRITE_TOOLS).toContain("addTables");
    expect(ADMIN_TOOLS).toContain("addTables");
    const v = await layoutVenue();
    const { cards } = await approved(v, [{ name: "B1", seats: 2 }]);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.state).toBe("approval-requested");
  });

  it("adds 27 tables in one approval, each area in rows of its own next to each other and none on another table", async () => {
    const v = await layoutVenue();
    const { cards, output } = await approved(v, [...numbered("A", 15, 4, "Main"), ...numbered("Q", 12, 2, "Patio")]);
    expect(cards).toHaveLength(1);
    expect(output).toMatchObject({ ok: true });
    expect(output.added).toHaveLength(27);
    const rows = await tablesOf(v);
    expect(rows).toHaveLength(31);
    const main = rows.filter((row) => row.zone === "Main");
    const patio = rows.filter((row) => row.zone === "Patio");
    expect(main).toHaveLength(15);
    expect(patio).toHaveLength(12);
    expect(main.every((row) => row.seats === 4 && row.shape === "round")).toBe(true);

    expect(new Set([...main, ...patio].map((row) => `${row.posX},${row.posY}`)).size).toBe(27);
    const at = (name: string) => must(rows.find((row) => row.name === name), name);
    // Main is three rows of five, in the order named, on the grid of 120 that the app's own form uses.
    expect(at("A2").posX).toBe(at("A1").posX + 120);
    expect(at("A2").posY).toBe(at("A1").posY);
    expect(at("A6").posY).toBe(at("A1").posY + 120);
    expect(at("A6").posX).toBe(at("A1").posX);
    // The Patio is a block of its own, below Main with an empty row between, in rows of four.
    expect(Math.min(...patio.map((row) => row.posY))).toBe(Math.max(...main.map((row) => row.posY)) + 240);
    expect(at("Q1").posX).toBe(at("A1").posX);
    expect(at("Q5").posY).toBe(at("Q1").posY + 120);
    // Nothing of the batch lands on a table the restaurant had.
    const before = rows.filter((row) => !row.zone || row.zone === "Terrace");
    for (const old of before) {
      for (const one of [...main, ...patio]) expect(Math.abs(old.posX - one.posX) >= 80 || Math.abs(old.posY - one.posY) >= 80).toBe(true);
    }
  });

  it("answers an approval sent twice as done, adds nothing the second time and has nothing to undo", async () => {
    const v = await layoutVenue();
    const { outputs } = await approved(v, [...numbered("A", 3, 4, "Main"), { name: "T1", seats: 2 }], 2);
    // T1 is there already with 2 seats and no zone asked: it counts as added, and is not taken away by Undo.
    expect(outputs[0]).toMatchObject({ ok: true, added: [{ name: "A1" }, { name: "A2" }, { name: "A3" }], alreadyThere: [{ id: "t1" }] });
    expect(outputs[1]).toMatchObject({ ok: true, added: [], alreadyThere: [{ name: "A1" }, { name: "A2" }, { name: "A3" }, { name: "T1" }] });
    expect(await tablesOf(v)).toHaveLength(7);
  });

  it("refuses the whole call, and adds nothing, when a name is taken by a different table", async () => {
    const v = await layoutVenue();
    const { output } = await approved(v, [{ name: "B1", seats: 2 }, { name: "t1", seats: 6 }]);
    expect(output).toEqual({ ok: false, code: "table_name_taken" });
    expect((await tablesOf(v)).map((row) => row.name).sort()).toEqual(["P1", "P2", "T1", "T2"]);
  });

  it("takes the tables it added away again when one of them cannot be written", async () => {
    const standing = new Set<string>();
    const answer = (data: unknown): VenueAnswer => ({ ok: true, data });
    const listed = () => answer({ tables: [...standing].map((id) => ({ id, name: id, seats: 2, posX: 0, posY: 0 })) });
    const api: VenueApi = {
      get: async () => listed(),
      post: async (_path, _key, body) => {
        const id = String((body as { id: string }).id);
        if (id === "b3") return { ok: false, code: "transient" };
        standing.add(id);
        return listed();
      },
      put: async () => answer({}),
      patch: async () => listed(),
      delete: async (path) => {
        standing.delete(decodeURIComponent(path.split("/").at(-1) ?? ""));
        return listed();
      },
    };
    const run = must(addTablesTool({ api, today: "2026-12-16" }).execute, "execute");
    const tables = [{ name: "B1", seats: 2 }, { name: "B2", seats: 2 }, { name: "B3", seats: 2 }, { name: "B4", seats: 2 }];
    expect(await run({ tables }, { toolCallId: "call-1", messages: [], context: {} })).toEqual({ ok: false, code: "transient" });
    expect([...standing]).toEqual([]);
  });

  it("is told on the spot when a name is used twice, or there are more tables than one call takes, and asks nobody", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    for (const tables of [[{ name: "B1", seats: 2 }, { name: "b1", seats: 4 }], numbered("X", MAX_TABLES_PER_CALL + 1, 2, "")]) {
      setAssistantModel(scripted([{ tool: "addTables", input: { tables }, id: `call-${crypto.randomUUID()}` }], { text: "Sorry." }));
      const asked = await chat(admin, v.id, [userMessage("add the tables")]);
      expect(toolParts(asked.assistant)[0]?.state).not.toBe("approval-requested");
    }
    expect(await tablesOf(v)).toHaveLength(4);
  });

  it("is offered to an admin and to nobody else", async () => {
    const v = await layoutVenue();
    const offered = async (role: "admin" | "write") => {
      const model = scripted({ text: "Hi." });
      setAssistantModel(model);
      await chat(await v.staff(role, "Someone"), v.id, [userMessage("hi")]);
      return (model.doStreamCalls[0]?.tools ?? []).map((tool) => tool.name);
    };
    expect(await offered("admin")).toContain("addTables");
    expect(await offered("write")).not.toContain("addTables");
  });
});
