import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { addMembership } from "../src/lib/memberships";
import type { AppliedPlan, PlanAnswer, ReservationBody, ReservationListBody } from "./api-body";
import { saturdayAhead } from "./dates";
import { must } from "./must";

/** Seating instructions and parties joined at one table (ADR-0035), through the HTTP API and against the database. */

const DATE = saturdayAhead();
let count = 0;

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE events, tombstones, idempotency_keys, table_allocations, reservations, guests, grants, api_keys, services, tables, venue_memberships, session, account, verification, "user", venues RESTART IDENTITY CASCADE`,
  );
});

type Who = { cookie: string } | { apikey: string };

/** A venue open 19:00–23:00 with the given tables, a signed-in member and a key that can both write. */
async function venue(room: { id: string; seats: number; x?: number }[], ceiling = 0) {
  const id = `share-${++count}`;
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id, timezone: "Europe/Madrid", overbookingCeiling: ceiling });
  await db.insert(services).values({ venueId: id, name: "dinner", openStart: "19:00", openEnd: "23:00" });
  await db.insert(tables).values(room.map((t) => ({ venueId: id, id: t.id, name: t.id.toUpperCase(), seats: t.seats, posX: t.x ?? 0, posY: 0 })));
  await addKey(db, `key-${id}`, "writer", [id], "write");
  const res = await auth.api.signUpEmail({ body: { name: "Owner", email: `${id}@example.com`, password: "password123" }, asResponse: true });
  const { user } = (await res.clone().json()) as { user: { id: string } };
  await addMembership(db, user.id, id, "write");
  const staff: Who = { cookie: res.headers.get("set-cookie") ?? "" };
  const key: Who = { apikey: `key-${id}` };
  const send = async <T>(who: Who, path: string, body?: unknown) => {
    const res = await app.request(`/v1/venues/${id}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...("cookie" in who ? { Cookie: who.cookie } : who) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T & { code?: string; details?: Record<string, unknown> } };
  };
  return {
    id,
    staff,
    key,
    send,
    check: (body: unknown, who: Who = staff) => send<PlanAnswer>(who, "/seating-plan/check", body),
    apply: (body: unknown, who: Who = staff) => send<AppliedPlan>(who, "/seating-plan", body),
  };
}

const party = (clientId: string, partySize: number, time = "20:00", extra: Record<string, unknown> = {}) => ({ clientId, time, partySize, durationMinutes: 120, ...extra });
const tablesOf = (answer: PlanAnswer): Record<string, string[]> => Object.fromEntries(answer.parties.map((p) => [p.clientId ?? p.id, p.tables]));
const joined = (answer: PlanAnswer) => answer.parties.filter((p) => p.joined).map((p) => p.clientId ?? p.id).sort();

describe("seating instructions in a suggestion", () => {
  it("gives every party a table of its own without an instruction, and offers people coming alone a shared one", async () => {
    const v = await venue([{ id: "t1", seats: 4 }, { id: "t2", seats: 2 }]);
    const parties = [party("a", 1), party("b", 1), party("c", 1), party("big", 2)];
    const answer = (await v.check({ date: DATE, mode: "suggest", parties })).body;
    expect(Object.values(tablesOf(answer)).filter((seats) => seats.length === 0)).toHaveLength(2);
    expect(joined(answer)).toEqual([]);
    expect(answer.suggestion?.sharing).toBeNull();
    expect(answer.suggestion?.leftOut.map((left) => left.reason)).toEqual(["full", "full"]);
    expect(answer.suggestion?.shareOption).toEqual({ upTo: 1, parties: 3, guests: 3, tables: 1, unseated: 0 });
  });

  it("without an instruction joins nobody and moves nobody's time, booked parties included, even on a full day", async () => {
    const v = await venue([{ id: "t1", seats: 4 }]);
    const booked = await v.apply({ date: DATE, create: [{ ...party("family", 3), tables: [], guest: { name: "Family Doe" } }] });
    const family = must(booked.body.created[0]).id;
    const parties = [party("alone", 1), party("pair", 2)];
    const answer = (await v.check({ date: DATE, mode: "suggest", parties })).body;
    expect(joined(answer)).toEqual([]);
    expect(answer.suggestion?.sharing).toBeNull();
    expect(answer.parties.map((p) => [p.clientId ?? p.id, p.time]).sort()).toEqual([["alone", "20:00"], [family, "20:00"], ["pair", "20:00"]].sort());
    expect(Object.values(tablesOf(answer)).filter((seats) => seats.length === 1)).toHaveLength(1);
  });

  it("lets people coming alone share when told, says where, and never shares more than it has to", async () => {
    const v = await venue([{ id: "t1", seats: 4 }, { id: "t2", seats: 2 }]);
    const parties = [party("a", 1), party("b", 1), party("c", 1), party("big", 2)];
    const answer = (await v.check({ date: DATE, mode: "suggest", parties, rules: { shareUpTo: 1 } })).body;
    expect(tablesOf(answer)).toEqual({ a: ["t1"], b: ["t1"], c: ["t1"], big: ["t2"] });
    expect(joined(answer)).toEqual(["a", "b", "c"]);
    expect(answer.suggestion?.sharing).toEqual({ parties: 3, guests: 3, tables: ["t1"] });
    expect(answer.suggestion?.leftOut).toEqual([]);
    // With a table for everyone, an instruction to share changes nothing.
    const roomy = await venue([{ id: "t1", seats: 2 }, { id: "t2", seats: 2 }, { id: "t3", seats: 2 }]);
    const alone = (await roomy.check({ date: DATE, mode: "suggest", parties: parties.slice(0, 3), rules: { shareUpTo: 1 } })).body;
    expect(joined(alone)).toEqual([]);
  });

  it("never puts two parties the person keeps apart at one table, and says why one is left out", async () => {
    const v = await venue([{ id: "t1", seats: 4 }]);
    const parties = [party("a", 1), party("b", 1), party("c", 1)];
    const rules = { shareUpTo: 1, keepApart: [[{ clientId: "a" }, { clientId: "c" }]] };
    const answer = (await v.check({ date: DATE, mode: "suggest", parties, rules })).body;
    const placed = tablesOf(answer);
    expect(placed.a.length > 0 && placed.c.length > 0).toBe(false);
    expect(answer.suggestion?.leftOut).toEqual([{ clientId: placed.a.length ? "c" : "a", reason: "kept_apart" }]);
  });

  it("lets a named set share whatever their sizes, and nobody else", async () => {
    const v = await venue([{ id: "t1", seats: 6 }]);
    const parties = [party("x", 3), party("y", 2), party("z", 1)];
    const rules = { shareSets: [[{ clientId: "x" }, { clientId: "y" }]] };
    const answer = (await v.check({ date: DATE, mode: "suggest", parties, rules })).body;
    expect(tablesOf(answer)).toEqual({ x: ["t1"], y: ["t1"], z: [] });
    expect(joined(answer)).toEqual(["x", "y"]);
  });

  it("seats parties of the threshold or more first when tables are scarce, whatever Seat first counts", async () => {
    const v = await venue([{ id: "t1", seats: 4 }]);
    const parties = [party("big", 3, "19:00"), party("early", 2, "18:00"), party("late", 2, "20:30")];
    const most = (await v.check({ date: DATE, mode: "suggest", seatFirst: "most_parties", parties, rules: { firstFrom: 5 } })).body;
    expect(tablesOf(most).big).toEqual([]);
    const first = (await v.check({ date: DATE, mode: "suggest", seatFirst: "most_parties", parties })).body;
    expect(tablesOf(first)).toEqual({ big: ["t1"], early: [], late: [] });
  });

  it("prefers tables away from each other for parties kept apart, where the floor says where tables stand", async () => {
    const v = await venue([{ id: "t1", seats: 2, x: 0 }, { id: "t2", seats: 2, x: 60 }, { id: "t3", seats: 3, x: 600 }]);
    const parties = [party("a", 2), party("b", 2)];
    const near = (await v.check({ date: DATE, mode: "suggest", parties })).body;
    // Without the instruction, the tables with no spare seat.
    expect([...tablesOf(near).a, ...tablesOf(near).b].sort()).toEqual(["t1", "t2"]);
    const apart = (await v.check({ date: DATE, mode: "suggest", parties, rules: { keepApart: [[{ clientId: "a" }, { clientId: "b" }]] } })).body;
    // One of them moves to the table that stands away from the others.
    expect([...tablesOf(apart).a, ...tablesOf(apart).b]).toContain("t3");
  });
});

describe("what may be joined", () => {
  it("joins only parties that arrive together: one coming later gets its own table or none", async () => {
    const v = await venue([{ id: "t1", seats: 4 }, { id: "t2", seats: 2 }]);
    const parties = [party("a", 1), party("b", 1), party("late", 1, "20:15"), party("big", 2)];
    const answer = (await v.check({ date: DATE, mode: "suggest", parties, rules: { shareUpTo: 1 } })).body;
    expect(tablesOf(answer).a).toEqual(tablesOf(answer).b);
    expect(joined(answer)).toEqual(["a", "b"]);
    expect(answer.suggestion?.leftOut).toEqual([{ clientId: "late", reason: "full" }]);
  });

  it("joins a saved party like one the plan adds, with or without a contact, and never one the plan says is told about", async () => {
    const v = await venue([{ id: "t1", seats: 2 }]);
    const booked = await v.apply({ date: DATE, create: [{ ...party("saved", 1), tables: ["t1"], guest: { name: "M", contact: "m@example.com" } }] });
    const idOf = (clientId: string) => must(booked.body.created.find((one) => one.clientId === clientId)).id;
    const parties = [party("a", 1), party("told", 1, "20:00", { ownTable: true })];
    const answer = (await v.check({ date: DATE, mode: "suggest", parties, rules: { shareUpTo: "any" } })).body;
    expect(joined(answer)).toEqual(["a", idOf("saved")].sort());
    expect(tablesOf(answer).told).toEqual([]);

    // The plan as the app then sends it: the saved party is replaced by the joined one, at the table it had.
    const one = { ...party("joined-a", 2), tables: ["t1"] };
    const cancel = [{ id: idOf("saved"), expectedVersion: 1 }];
    const checked = (await v.check({ date: DATE, parties: [one], cancel })).body;
    expect(checked.problems).toEqual([]);
    expect(checked.summary).toMatchObject({ parties: 1, guests: 2 });
    expect((await v.check({ date: DATE, parties: [one], cancel: [{ id: idOf("saved"), expectedVersion: 7 }] })).body.problems.map((p) => p.kind)).toContain("reservation_changed");
    // The reservation keeps who it is made of, each with the contact they gave, so the plan can take it apart again.
    const members = { members: [{ name: "Ana", partySize: 1 }, { name: "M", contact: "m@example.com", partySize: 1 }] };
    const saved = await v.apply({ date: DATE, create: [{ ...one, guest: { name: "Ana · M" }, joined: members }], cancel: cancel.map((each) => ({ ...each, replaced: true })) });
    expect(saved.body).toMatchObject({ applied: true, created: [{ clientId: "joined-a" }], cancelled: [{ id: idOf("saved") }] });
    const stored = (await v.send<{ joined?: unknown }>(v.staff, `/reservations/${must(saved.body.created[0]).id}`)).body;
    expect(stored.joined).toEqual(members);
    expect((await v.apply({ date: DATE, create: [{ ...party("x", 2), tables: [], joined: { members: [{ name: "One", partySize: 2 }] } }] })).status).toBe(400);
  });

  it("checks a joined party as one: its guests together need a table that seats them", async () => {
    const v = await venue([{ id: "t1", seats: 2 }]);
    const checked = (await v.check({ date: DATE, parties: [party("abc", 3, "20:00", { tables: ["t1"] })] })).body;
    expect(checked.problems.map((p) => p.kind)).toEqual(["table_too_small"]);
  });
});

describe("saving parties that still need a table", () => {
  it("lets a signed-in member save them whatever the ceiling, and keeps a key to the ceiling", async () => {
    const v = await venue([{ id: "t1", seats: 4 }]);
    const create = [{ ...party("a", 4), tables: ["t1"] }, { ...party("b", 2), tables: [] }];
    expect(await v.apply({ date: DATE, create }, v.key)).toMatchObject({ status: 409, body: { code: "no_suitable_table" } });
    const saved = await v.apply({ date: DATE, create });
    expect(saved.status).toBe(200);
    const day = (await v.send<ReservationListBody>(v.staff, `/reservations?date=${DATE}`)).body;
    expect(day.reservations.map((r) => r.tables).sort()).toEqual([[], ["t1"]]);
  });
});

describe("a single staff booking with no single table free", () => {
  it("joins nothing for a member, names the tables that could be joined, and still joins for a key", async () => {
    const v = await venue([{ id: "t1", seats: 4, x: 0 }, { id: "t2", seats: 4, x: 60 }]);
    const asked = await v.send<ReservationBody>(v.staff, "/reservations", { date: DATE, time: "20:00", partySize: 6 });
    expect(asked).toMatchObject({ status: 409, body: { code: "no_suitable_table", details: { joinable: ["t1", "t2"] } } });
    const byKey = await v.send<ReservationBody>(v.key, "/reservations", { date: DATE, time: "20:00", partySize: 6 });
    expect(byKey.status).toBe(200);
    expect(byKey.body.tables).toEqual(["t1", "t2"]);
  });
});
