import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { reservations, services, tableAllocations, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { deleteTable, listTables, upsertTable } from "../src/lib/catalog";
import { addMembership } from "../src/lib/memberships";
import {
  cancelReservation,
  createReservation,
  explainSlot,
  getAvailability,
  getFloorPlan,
  getPacing,
  getReservation,
  getTableAvailability,
  listByDate,
  modifyReservation,
  setStatus,
} from "../src/lib/reservations";
import { applySeatingPlan } from "../src/lib/seating-plan";
import { addDays, localDateTime } from "../src/lib/time";
import { PARK, dropParkTrigger, holdPark, installParkTrigger, parked, waitUntil } from "./event-park";
import { json } from "./json";
import { must } from "./must";
import { at } from "./clock";

// C81, ADR-0030: a table that a reservation still holds cannot be removed.
const TZ = "Europe/Madrid";
const TODAY = localDateTime(new Date(), TZ).date;
const TOMORROW = addDays(TODAY, 1);
const YESTERDAY = addDays(TODAY, -1);
/** Late tomorrow, when a party of tomorrow can be seated and one that did not come is a no-show. */
const lateTomorrow = <T>(run: () => Promise<T>) => at(`${TOMORROW}T21:30:00Z`, run);

let venueCount = 0;
let keyCount = 0;
const key = () => `tr-${++keyCount}`;

/** A venue open all day, with T1 and T2 of four seats and T3 of two. */
async function seedVenue() {
  const venueId = `tr-${++venueCount}`;
  await db.insert(venues).values({ id: venueId, name: "Casa", timezone: TZ, enabled: true, noticeAddress: "casa@example.com" });
  await db.insert(services).values({ venueId, name: "all day", openStart: "00:00", openEnd: "00:00" });
  await db.insert(tables).values([
    { id: "t1", venueId, name: "T1", seats: 4, zone: "Terrace", shape: "square", posX: 120, posY: 80, rotation: 90 },
    { id: "t2", venueId, name: "T2", seats: 4 },
    { id: "t3", venueId, name: "T3", seats: 2 },
  ]);
  return venueId;
}

async function book(venueId: string, date: string, tableIds: string[] | undefined = ["t1"], time = "12:00") {
  const created = await createReservation(db, venueId, { date, time, partySize: 2, tableIds, guestName: "Ana" }, key());
  if (!created.ok) throw new Error(`create failed: ${created.code}`);
  return created.id;
}

const tableIds = async (venueId: string) => (await listTables(db, venueId)).map((t) => t.id);

async function holds(reservationId: string) {
  return (await db.select().from(tableAllocations).where(eq(tableAllocations.reservationId, reservationId))).map((a) => a.tableId);
}

async function adminCookie(venueId: string, role: "admin" | "write" = "admin") {
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `tr-${++keyCount}@example.com`, password: "password123" },
    asResponse: true,
  });
  const { user } = await json<{ user: { id: string } }>(res.clone());
  await addMembership(db, user.id, venueId, role);
  return must(res.headers.get("set-cookie"), "the session cookie");
}

function request(venueId: string, path: string, who: Record<string, string | undefined>, method = "GET", body?: unknown) {
  return app.request(`/v1/venues/${venueId}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost:3000", "Idempotency-Key": key(), ...who },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, guest_audit, guests, grants, api_keys, services, tables, venue_memberships, session, account, verification, "user", venues RESTART IDENTITY CASCADE`,
  );
});

describe("removing a table that reservations hold (C81)", () => {
  it("refuses while an upcoming reservation holds the table, and says how many and from when", async () => {
    const v = await seedVenue();
    await book(v, addDays(TODAY, 9));
    await book(v, addDays(TODAY, 3));
    await book(v, addDays(TODAY, 3), ["t1", "t2"], "18:00");

    expect(await deleteTable(db, v, "t1")).toEqual({
      ok: false,
      code: "table_in_use",
      reservations: 3,
      nextDate: addDays(TODAY, 3),
    });
    expect(await tableIds(v)).toEqual(["t1", "t2", "t3"]);
    // T2 is held by one of them only.
    expect(await deleteTable(db, v, "t2")).toMatchObject({ ok: false, reservations: 1, nextDate: addDays(TODAY, 3) });
    // T3 is held by none.
    expect(await deleteTable(db, v, "t3")).toEqual({ ok: true });
    expect(await tableIds(v)).toEqual(["t1", "t2"]);
  });

  it("refuses while a party is seated at the table today", async () => {
    const v = await seedVenue();
    const id = await book(v, TODAY);
    expect((await setStatus(db, v, id, "seated", key(), null)).ok).toBe(true);
    expect(await deleteTable(db, v, "t1")).toEqual({ ok: false, code: "table_in_use", reservations: 1, nextDate: TODAY });
  });

  it("counts today from the venue's clock, so a reservation that ends today still holds its table", async () => {
    const v = await seedVenue();
    await book(v, TOMORROW, ["t1"], "00:00");
    const lateTomorrow = new Date(new Date(`${TOMORROW}T12:00:00Z`).getTime() + 10 * 60 * 60 * 1000);
    expect(await deleteTable(db, v, "t1", { now: lateTomorrow })).toMatchObject({ ok: false, code: "table_in_use" });
    const dayAfter = new Date(`${addDays(TOMORROW, 1)}T12:00:00Z`);
    expect(await deleteTable(db, v, "t1", { now: dayAfter })).toEqual({ ok: true });
  });

  it("lets a table go once nothing unfinished holds it: ended, no-show, cancelled and past reservations do not block", async () => {
    const v = await seedVenue();
    const attended = await book(v, TOMORROW, ["t1"], "12:00");
    expect((await lateTomorrow(() => setStatus(db, v, attended, "seated", key(), null))).ok).toBe(true);
    expect((await setStatus(db, v, attended, "attended", key(), null)).ok).toBe(true);
    const noShow = await book(v, TOMORROW, ["t1"], "15:00");
    expect((await lateTomorrow(() => setStatus(db, v, noShow, "no_show", key(), null))).ok).toBe(true);
    const cancelled = await book(v, TOMORROW, ["t1"], "18:00");
    expect((await cancelReservation(db, v, cancelled, key(), null)).ok).toBe(true);
    // Never marked: yesterday's reservation still reads booked.
    const stale = await book(v, YESTERDAY, ["t1"], "12:00");

    expect(await deleteTable(db, v, "t1")).toEqual({ ok: true });
    expect(await tableIds(v)).toEqual(["t2", "t3"]);

    // Their history still reads, table included.
    expect((await getReservation(db, v, attended))?.tableIds).toEqual(["t1"]);
    expect((await getReservation(db, v, noShow))?.tableIds).toEqual(["t1"]);
    expect((await getReservation(db, v, stale))?.tableIds).toEqual(["t1"]);
    expect((await listByDate(db, v, TOMORROW)).map((r) => r.id).sort()).toEqual([attended, noShow, cancelled].sort());
    expect((await listByDate(db, v, YESTERDAY)).map((r) => r.status)).toEqual(["booked"]);
  });

  it("removes nothing of another venue, and an unknown table is still a quiet no-op", async () => {
    const a = await seedVenue();
    const b = await seedVenue();
    await book(b, TOMORROW);
    expect(await deleteTable(db, a, "t1")).toEqual({ ok: true });
    expect(await tableIds(a)).toEqual(["t2", "t3"]);
    expect(await tableIds(b)).toEqual(["t1", "t2", "t3"]);
    expect(await deleteTable(db, a, "t1")).toEqual({ ok: true });
    expect(await deleteTable(db, a, "nope")).toEqual({ ok: true });
  });

  it("frees the table for removal once its reservations move to another table or are cancelled", async () => {
    const v = await seedVenue();
    const moved = await book(v, TOMORROW);
    const dropped = await book(v, addDays(TODAY, 2));
    expect(await deleteTable(db, v, "t1")).toMatchObject({ ok: false, reservations: 2, nextDate: TOMORROW });
    expect((await modifyReservation(db, v, moved, { tableIds: ["t2"] }, key())).ok).toBe(true);
    expect(await deleteTable(db, v, "t1")).toMatchObject({ ok: false, reservations: 1, nextDate: addDays(TODAY, 2) });
    expect((await cancelReservation(db, v, dropped, key(), null)).ok).toBe(true);
    expect(await deleteTable(db, v, "t1")).toEqual({ ok: true });
  });

  it("puts a removed table back as it was, and its past reservations name it again", async () => {
    const v = await seedVenue();
    const before = must((await listTables(db, v)).find((t) => t.id === "t1"));
    const past = await book(v, YESTERDAY);
    expect(await deleteTable(db, v, "t1")).toEqual({ ok: true });
    // What the staff app's Undo sends: the same id, then its place on the plan.
    await upsertTable(db, v, { id: before.id, name: before.name, seats: before.seats, zone: before.zone, shape: before.shape });
    const { updateTableLayout } = await import("../src/lib/catalog");
    await updateTableLayout(db, v, "t1", { x: before.posX, y: before.posY, rotation: before.rotation });
    expect((await listTables(db, v)).find((t) => t.id === "t1")).toEqual(before);
    expect((await getReservation(db, v, past))?.tableIds).toEqual(["t1"]);
    expect((await book(v, TOMORROW)).length).toBeGreaterThan(0);
  });
});

describe("removing a table over HTTP (C81)", () => {
  it("answers 409 table_in_use with the count and the next date, to a session and to an admin key, and changes nothing", async () => {
    const v = await seedVenue();
    await book(v, addDays(TODAY, 4));
    await book(v, addDays(TODAY, 2), ["t1"], "20:00");
    const cookie = await adminCookie(v);
    await addKey(db, `admin-${v}`, "boss", [v], "admin");

    for (const who of [{ cookie }, { apikey: `admin-${v}` }]) {
      const res = await request(v, "/tables/t1", who, "DELETE");
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        code: "table_in_use",
        message: `2 reservations still hold this table. The next one is on ${addDays(TODAY, 2)}.`,
        retryable: false,
        details: { reservations: 2, nextDate: addDays(TODAY, 2) },
      });
    }
    const list = await json<{ tables: { id: string }[] }>(await request(v, "/tables", { cookie }));
    expect(list.tables.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });

  it("words one reservation in the singular", async () => {
    const v = await seedVenue();
    await book(v, TOMORROW);
    const res = await request(v, "/tables/t1", { cookie: await adminCookie(v) }, "DELETE");
    expect((await json(res)).message).toBe(
      `1 reservation still holds this table. It is on ${TOMORROW}.`,
    );
  });

  it("removes a free table as before and returns the tables left", async () => {
    const v = await seedVenue();
    const res = await request(v, "/tables/t3", { cookie: await adminCookie(v) }, "DELETE");
    expect(res.status).toBe(200);
    expect((await json<{ tables: { id: string }[] }>(res)).tables.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("is still for admins only, and says nothing of a held table to anyone else", async () => {
    const v = await seedVenue();
    await book(v, TOMORROW);
    const res = await request(v, "/tables/t1", { cookie: await adminCookie(v, "write") }, "DELETE");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "forbidden", message: "forbidden", retryable: false });
    const other = await seedVenue();
    const stranger = await request(v, "/tables/t1", { cookie: await adminCookie(other) }, "DELETE");
    expect(stranger.status).toBe(404);
    expect(await tableIds(v)).toEqual(["t1", "t2", "t3"]);
  });
});

describe("a booking and a removal at the same moment (C81)", () => {
  /** True when a booked or seated reservation from today on holds a table the venue no longer has. */
  async function dangling(venueId: string) {
    const rows = await db
      .select({ tableId: tableAllocations.tableId })
      .from(tableAllocations)
      .innerJoin(reservations, eq(reservations.id, tableAllocations.reservationId))
      .where(and(eq(tableAllocations.venueId, venueId), eq(tableAllocations.active, true)));
    const known = new Set(await tableIds(venueId));
    return rows.filter((r) => !known.has(r.tableId)).length;
  }

  it("never leaves a reservation on a removed table when the booking names it", async () => {
    for (let round = 0; round < 12; round++) {
      const v = await seedVenue();
      const [booked, removed] = await Promise.all([
        createReservation(db, v, { date: TOMORROW, time: "12:00", partySize: 2, tableIds: ["t1"] }, key()),
        deleteTable(db, v, "t1"),
      ]);
      expect(await dangling(v)).toBe(0);
      // Exactly one of them wins: the booking holds a table that is still there, or the table went and nothing was booked.
      if (removed.ok) expect(booked).toEqual({ ok: false, code: "invalid_request" });
      else expect(booked.ok).toBe(true);
    }
  });

  it("never leaves a reservation on a removed table when the engine picks it", async () => {
    for (let round = 0; round < 12; round++) {
      const v = await seedVenue();
      // T3 is the only table of two seats, so the engine picks it for a party of 2.
      const [booked, removed] = await Promise.all([
        createReservation(db, v, { date: TOMORROW, time: "12:00", partySize: 2 }, key()),
        deleteTable(db, v, "t3"),
      ]);
      expect(await dangling(v)).toBe(0);
      expect(booked.ok).toBe(true);
      if (!booked.ok) continue;
      const held = await holds(booked.id);
      if (removed.ok) expect(held).not.toContain("t3");
      else expect(held).toEqual(["t3"]);
    }
  });

  it("never leaves a reservation on a removed table when a move, a seating plan or a reopened no-show takes it", async () => {
    for (let round = 0; round < 8; round++) {
      const v = await seedVenue();
      const moving = await book(v, TOMORROW, ["t2"]);
      const planned = await book(v, TOMORROW, ["t3"], "18:00");
      const reopened = await book(v, TOMORROW, ["t1"], "21:00");
      expect((await lateTomorrow(() => setStatus(db, v, reopened, "no_show", key(), null))).ok).toBe(true);
      const results = await Promise.all([
        modifyReservation(db, v, moving, { tableIds: ["t1"] }, key()),
        applySeatingPlan(db, v, { changes: [{ id: planned, expectedVersion: 1, partySize: 2, tables: ["t1"] }], create: [], cancel: [] }, key(), { principal: "staff", origin: null }),
        setStatus(db, v, reopened, "booked", key(), null),
        deleteTable(db, v, "t1"),
      ]);
      expect(await dangling(v)).toBe(0);
      const removed = results[3];
      if (removed.ok) {
        expect(results[0]).toEqual({ ok: false, code: "invalid_request" });
        expect(results[1]).toEqual({ ok: false, code: "invalid_request" });
        expect(results[2]).toEqual({ ok: false, code: "table_required" });
      }
    }
  });
});

describe("a write that is still running holds its table against removal (C81)", () => {
  const PARKED = { channel: "staff", actor: PARK } as const;

  beforeAll(installParkTrigger);
  afterAll(dropParkTrigger);

  /** Sessions waiting on a lock other than the park: the removal, held back by the write. */
  async function waiting() {
    const { rows } = await db.execute<{ n: number }>(
      sql`select count(*) as n from pg_locks where not granted and not (locktype = 'advisory' and classid = 0 and objid = 4242)`,
    );
    return Number(rows[0].n);
  }

  /** Runs `write` up to the moment before it commits, starts the removal of T1, then lets the write finish. */
  async function removeDuring(v: string, write: () => Promise<{ ok: boolean }>) {
    const park = await holdPark();
    let removed = false;
    try {
      const writing = write();
      await waitUntil(async () => (await parked()) === 1, "the write to reach its commit");
      const removal = deleteTable(db, v, "t1").finally(() => (removed = true));
      await waitUntil(async () => removed || (await waiting()) >= 1, "the removal to wait or finish");
      // The write has not committed, so the removal can only be waiting for it.
      expect(removed).toBe(false);
      await park.release();
      expect((await writing).ok).toBe(true);
      return await removal;
    } catch (error) {
      await park.release().catch(() => undefined);
      throw error;
    }
  }

  const refused = { ok: false, code: "table_in_use", reservations: 1, nextDate: TOMORROW };

  it("a booking that names the table", async () => {
    const v = await seedVenue();
    const write = () => createReservation(db, v, { date: TOMORROW, time: "12:00", partySize: 2, tableIds: ["t1"], origin: PARKED }, key());
    expect(await removeDuring(v, write)).toEqual(refused);
    expect(await tableIds(v)).toEqual(["t1", "t2", "t3"]);
  });

  it("a booking the engine gives the table to", async () => {
    const v = await seedVenue();
    // A party of 4 on a venue whose other table of four is taken: the engine picks T1.
    await book(v, TOMORROW, ["t2"]);
    const write = () => createReservation(db, v, { date: TOMORROW, time: "12:00", partySize: 4, origin: PARKED }, key());
    expect(await removeDuring(v, write)).toEqual(refused);
  });

  it("a reservation moved onto the table", async () => {
    const v = await seedVenue();
    const id = await book(v, TOMORROW, ["t2"]);
    expect(await removeDuring(v, () => modifyReservation(db, v, id, { tableIds: ["t1"], origin: PARKED }, key()))).toEqual(refused);
  });

  it("a seating plan that uses the table", async () => {
    const v = await seedVenue();
    const id = await book(v, TOMORROW, ["t2"]);
    const write = () => applySeatingPlan(db, v, { changes: [{ id, expectedVersion: 1, partySize: 2, tables: ["t1"] }], create: [], cancel: [] }, key(), { principal: "staff", origin: PARKED });
    expect(await removeDuring(v, write)).toEqual(refused);
  });

  it("a no-show put back to booked on the table", async () => {
    const v = await seedVenue();
    const id = await book(v, TOMORROW);
    expect((await lateTomorrow(() => setStatus(db, v, id, "no_show", key(), null))).ok).toBe(true);
    expect(await removeDuring(v, () => setStatus(db, v, id, "booked", key(), PARKED))).toEqual(refused);
  });

  it("a stale reservation moved to a later day on the table it kept", async () => {
    const v = await seedVenue();
    const id = await book(v, YESTERDAY);
    expect(await removeDuring(v, () => modifyReservation(db, v, id, { date: TOMORROW, origin: PARKED }, key()))).toEqual(refused);
  });
});

describe("a reservation left on a table that no longer exists", () => {
  /** What an older database can hold: the table row is gone and the reservation still points at it. */
  async function strand(status: "booked" | "seated" = "booked") {
    const v = await seedVenue();
    const id = await book(v, TOMORROW);
    if (status === "seated") expect((await lateTomorrow(() => setStatus(db, v, id, "seated", key(), null))).ok).toBe(true);
    await db.delete(tables).where(and(eq(tables.venueId, v), eq(tables.id, "t1")));
    return { v, id };
  }

  it("reads everywhere without failing, and the reservation still names the table it held", async () => {
    const { v, id } = await strand();
    expect((await getReservation(db, v, id))?.tableIds).toEqual(["t1"]);
    expect((await listByDate(db, v, TOMORROW)).map((r) => r.tableIds)).toEqual([["t1"]]);
    const floor = await getFloorPlan(db, v, TOMORROW, "12:00");
    expect(floor.map((t) => [t.id, t.state])).toEqual([["t2", "free"], ["t3", "free"]]);
    expect((await getTableAvailability(db, v, TOMORROW, "12:00", 2)).map((t) => [t.id, t.available])).toEqual([["t2", true], ["t3", true]]);
    const slots = (await getAvailability(db, v, TOMORROW, 2))["all day"] ?? [];
    expect(slots.find((s) => s.time === "12:00")?.available).toBe(true);
    expect(must(await explainSlot(db, v, { date: TOMORROW, time: "12:00", partySize: 2 }), "an explanation").available).toBe(true);
    expect((await getPacing(db, v, TOMORROW))[0].slots.find((s) => s.time === "12:00")).toEqual({ time: "12:00", capacity: 6, covers: 2 });

    const cookie = await adminCookie(v);
    for (const path of [`/reservations/${id}`, `/agenda?date=${TOMORROW}`, `/floor?date=${TOMORROW}&time=12:00`, "/floor", `/reservations/${id}/trace`, `/reservations/search?dateStart=${TOMORROW}&dateEnd=${TOMORROW}`]) {
      expect((await request(v, path, { cookie })).status, path).toBe(200);
    }
  });

  it("cannot be seated until staff give it a table that exists", async () => {
    const { v, id } = await strand();
    expect(await setStatus(db, v, id, "seated", key(), null)).toEqual({ ok: false, code: "table_required" });
    expect((await getReservation(db, v, id))?.status).toBe("booked");
    expect((await modifyReservation(db, v, id, { tableIds: ["t2"] }, key())).ok).toBe(true);
    expect(await holds(id)).toEqual(["t2"]);
    expect((await lateTomorrow(() => setStatus(db, v, id, "seated", key(), null))).ok).toBe(true);
  });

  it("cannot be moved in time or grown while it points at the missing table, and its notes still save", async () => {
    const { v, id } = await strand();
    expect(await modifyReservation(db, v, id, { time: "13:00" }, key())).toEqual({ ok: false, code: "table_required" });
    expect(await modifyReservation(db, v, id, { partySize: 3 }, key())).toEqual({ ok: false, code: "table_required" });
    expect((await modifyReservation(db, v, id, { commentary: "Window" }, key())).ok).toBe(true);
    expect((await modifyReservation(db, v, id, { time: "13:00", tableIds: ["t3"] }, key())).ok).toBe(true);
    expect(await holds(id)).toEqual(["t3"]);
  });

  it("can still be ended or cancelled, so staff can close it", async () => {
    const seated = await strand("seated");
    expect((await setStatus(db, seated.v, seated.id, "attended", key(), null)).ok).toBe(true);
    const booked = await strand();
    expect((await cancelReservation(db, booked.v, booked.id, key(), null)).ok).toBe(true);
  });

  it("is not reopened onto the missing table", async () => {
    const { v, id } = await strand();
    expect((await lateTomorrow(() => setStatus(db, v, id, "no_show", key(), null))).ok).toBe(true);
    expect(await setStatus(db, v, id, "booked", key(), null)).toEqual({ ok: false, code: "table_required" });
    // Once the table is back, as Undo puts it, the reservation reopens on it.
    await upsertTable(db, v, { id: "t1", name: "T1", seats: 4 });
    expect((await setStatus(db, v, id, "booked", key(), null)).ok).toBe(true);
  });
});
