import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { DAY, GROUPS, layoutVenue, RAIN } from "./layout-helpers";
import type { Json } from "./seating-helpers";

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});

type Venue = Awaited<ReturnType<typeof layoutVenue>>;
const check = async (v: Venue, body: Record<string, unknown> = {}) =>
  (await v.send("POST", "/seating-plan/check", { date: DAY, parties: [], ...body })).body;
const apply = (v: Venue, body: Record<string, unknown>) => v.send("POST", "/seating-plan", { date: DAY, ...body });
async function putOn(v: Venue, layout: typeof RAIN, when: Record<string, unknown> = { date: DAY }) {
  await v.save({ layouts: [layout] });
  const chosen = await v.choose({ layoutId: layout.id, when });
  if (chosen.status !== 200) throw new Error(JSON.stringify(chosen.body));
}

describe("the seating plan under a floor layout (C89)", () => {
  it("names the tables that a party's table is joined with", async () => {
    const v = await layoutVenue();
    await v.book({ tables: ["t1"] });
    await putOn(v, GROUPS, { date: DAY });
    expect((await check(v)).problems[0]).toMatchObject({ kind: "table_unavailable", tables: ["t1"], reason: "joined", with: ["T2"] });
  });

  it("names a booked party on a closed table, and its fix works", async () => {
    const v = await layoutVenue();
    const out = await v.book({ tables: ["p1"], zone: "Terrace" });
    const seated = await v.book({ tables: ["p2"] });
    await v.send("POST", `/reservations/${seated.id}/status`, { status: "seated" });
    await putOn(v, RAIN, { date: DAY, start: "18:00", end: "23:30" });

    const { problems } = await check(v);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ kind: "table_unavailable", parties: [{ id: out.id }], tables: ["p1"], reason: "closed", until: "23:30" });
    // It asked for the terrace, which has nothing left, so a table inside is offered.
    const [fix] = problems[0].fixes;
    expect(fix).toEqual({ kind: "table", edits: [{ id: out.id, tables: ["t1"] }] });
    expect((await apply(v, { changes: [{ id: out.id, expectedVersion: out.version, tables: fix.edits[0].tables }] })).status).toBe(200);
    expect((await check(v)).problems).toEqual([]);
  });

  it("finds everyone a table after the terrace closes, moving nobody who is fine", async () => {
    const v = await layoutVenue();
    const inside = await v.book({ tables: ["t1"] });
    const out = await v.book({ tables: ["p1"], zone: "Terrace" });
    const late = await v.book({ tables: ["p2"], time: "22:00", partySize: 4 });
    await putOn(v, RAIN);
    const { parties, suggestion } = await check(v, { mode: "suggest" });
    const at = (id: string) => parties.find((party: Json) => party.id === id);
    expect(suggestion.complete).toBe(true);
    expect(at(inside.id)).toMatchObject({ tables: ["t1"], moved: false });
    expect(at(out.id)).toMatchObject({ tables: ["t2"], moved: true });
    expect(at(late.id)).toMatchObject({ tables: ["t1", "t2"], moved: true });
    const changes = parties.filter((party: Json) => party.moved).map(({ id, tables }: Json) => ({ id, tables, expectedVersion: 1 }));
    expect((await apply(v, { changes })).status).toBe(200);
    expect((await v.layouts()).needTable).toEqual([]);
  });

  it("gives a join whole, and never one of its tables", async () => {
    const v = await layoutVenue();
    const five = await v.book({ tables: ["p1", "p2"], partySize: 5 });
    const two = await v.book({ tables: ["t1"], time: "18:00" });
    await putOn(v, { ...GROUPS, changes: { ...GROUPS.changes, closed: ["p1"] } });
    const { parties, problems } = await check(v, { mode: "suggest" });
    expect(problems.map((problem: Json) => [problem.parties[0].id, problem.reason])).toEqual([[two.id, "joined"], [five.id, "closed"]]);
    expect(parties.find((party: Json) => party.id === five.id).tables).toEqual(["t1", "t2"]);
    expect([["t1", "t2"], ["p2"]]).toContainEqual(parties.find((party: Json) => party.id === two.id).tables);
  });

  it("does not put two parties at a table and at the join it is part of", async () => {
    const v = await layoutVenue();
    await putOn(v, GROUPS, { date: DAY, start: "20:00", end: "23:30" });
    const parties = [
      { clientId: "early", time: "18:00", partySize: 2 },
      { clientId: "big", time: "20:00", partySize: 5 },
      { clientId: "four", time: "20:00", partySize: 4 },
      { clientId: "other", time: "20:00", partySize: 4 },
    ];
    const answer = await check(v, { mode: "suggest", parties });
    expect(answer.parties.every((party: Json) => party.tables.length > 0)).toBe(true);
    const create = answer.parties.map(({ clientId, time, partySize, tables }: Json) => ({ clientId, time, partySize, tables }));
    expect((await apply(v, { create })).status).toBe(200);
  });

  it("refuses a plan that names a closed table, says which party, and lets one keep it that only shrinks", async () => {
    const v = await layoutVenue();
    const out = await v.book({ tables: ["p1"], partySize: 3 });
    await putOn(v, RAIN);
    const change = { id: out.id, expectedVersion: out.version };
    const moved = await apply(v, { changes: [{ ...change, time: "21:00" }] });
    expect(moved.body).toMatchObject({ code: "table_unavailable", details: { party: { id: out.id }, tables: [{ name: "P1", reason: "closed" }] } });
    expect((await apply(v, { create: [{ clientId: "new", time: "20:00", partySize: 2, tables: ["p2"] }] })).body.code).toBe("table_unavailable");
    expect((await apply(v, { changes: [{ ...change, partySize: 2 }] })).status).toBe(200);
  });

  it("counts the seats there are at the time", async () => {
    const v = await layoutVenue();
    await putOn(v, RAIN);
    const answer = await check(v, { parties: [{ clientId: "big", time: "20:00", partySize: 6 }] });
    expect(answer.problems[0]).toMatchObject({ kind: "not_enough_seats", guests: 6, seats: 4 });
    expect(answer.summary.busiest.seats).toBe(4);
  });
});
