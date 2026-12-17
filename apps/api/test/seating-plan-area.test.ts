import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { saturdayAhead } from "./dates";
import { seatingVenue } from "./seating-helpers";

const DATE = saturdayAhead();
const ROOM = [
  { id: "m1", seats: 4, zone: "Main" },
  { id: "m2", seats: 8, zone: "Main" },
  { id: "p1", seats: 4, zone: "Patio" },
  { id: "p2", seats: 8, zone: "Patio" },
];

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

describe("a party's area in a seating plan", () => {
  it("is where a suggestion seats a party the plan takes from its tables", async () => {
    const v = await seatingVenue("area", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 3, tables: ["m1"], zone: "Main" });
    const moved = await v.check({ date: DATE, mode: "suggest", parties: [{ id: a.id, expectedVersion: 1, zone: "Patio", tables: [] }] });
    expect(moved.status).toBe(200);
    expect(moved.body.parties.find((party) => party.id === a.id)).toMatchObject({ tables: ["p1"], moved: true });
    // A table it keeps is the person's choice, as when they seat a party outside its area themselves.
    const kept = await v.check({ date: DATE, mode: "suggest", parties: [{ id: a.id, expectedVersion: 1, zone: "Patio" }] });
    expect(kept.body.parties.find((party) => party.id === a.id)).toMatchObject({ tables: ["m1"], moved: false });
  });

  it("is stored with the tables, and a table of another area is the person's choice", async () => {
    const v = await seatingVenue("area", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 3, tables: ["m1"], zone: "Main" });
    expect((await v.apply({ date: DATE, changes: [{ id: a.id, expectedVersion: 1, zone: "Patio", tables: ["p1"] }] })).status).toBe(200);
    expect(await v.read(a.id)).toMatchObject({ zone: "Patio", tables: ["p1"], version: 2 });
    // Only the area changing is a change too, and the check takes it as it is.
    expect((await v.apply({ date: DATE, changes: [{ id: a.id, expectedVersion: 2, zone: "" }] })).status).toBe(200);
    expect(await v.read(a.id)).toMatchObject({ zone: "", tables: ["p1"], version: 3 });
    expect((await v.check({ date: DATE, parties: [{ id: a.id, expectedVersion: 3, zone: "Main" }] })).body.problems).toEqual([]);
  });
});
