import { and, eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string }[] }));
vi.mock("../src/lib/mailer", async (original) => ({
  ...(await original<typeof import("../src/lib/mailer")>()),
  sendEmail: async (_key: string, _from: string, to: string, subject: string) => {
    mail.sent.push({ to, subject });
  },
}));

import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, reservations, sentEmails, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { saturdayAhead } from "./dates";
import type { ReservationBody } from "./api-body";
import { seatingVenue } from "./seating-helpers";

const DATE = saturdayAhead();
const ROOM = [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }, { id: "t3", seats: 2 }];

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

const eventsOf = async (venueId: string) =>
  (await db.select().from(events).where(eq(events.venueId, venueId)).orderBy(events.id)).map((e) => `${e.type} ${e.version}`);

describe("applying a plan", () => {
  it("still takes the request it took before", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    const answer = await v.apply({ changes: [{ id: a.id, expectedVersion: 1, partySize: 3, tables: ["t2"] }] });
    expect(answer).toEqual({ status: 200, body: { applied: true, changed: [{ id: a.id, version: 2 }], created: [], cancelled: [] } });
    expect(await v.read(a.id)).toMatchObject({ partySize: 3, tables: ["t2"], time: "20:00", durationMinutes: 120 });
  });

  it("swaps tables, sets times and stays, and adds parties, all in one go", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 4, tables: ["t1"] });
    const b = await v.book({ date: DATE, time: "20:00", partySize: 4, tables: ["t2"] });
    const answer = await v.apply({
      date: DATE,
      changes: [
        { id: a.id, expectedVersion: 1, tables: ["t2"], time: "19:30", durationMinutes: 90 },
        { id: b.id, expectedVersion: 1, tables: ["t1"] },
      ],
      // Fits only because the first party now leaves at 21:00.
      create: [{ clientId: "ruiz", time: "21:00", partySize: 4, tables: ["t2"], guest: { name: "Ruiz", contact: "ruiz@example.com" }, commentary: "Window" }],
    });
    expect(answer.status).toBe(200);
    expect(answer.body.created).toMatchObject([{ clientId: "ruiz", version: 1 }]);
    expect(await v.read(a.id)).toMatchObject({ tables: ["t2"], time: "19:30", durationMinutes: 90, version: 2 });
    expect(await v.read(b.id)).toMatchObject({ tables: ["t1"], time: "20:00", version: 2 });
    expect(await v.read(answer.body.created[0].id)).toMatchObject({
      tables: ["t2"], time: "21:00", durationMinutes: 120, partySize: 4, status: "booked", commentary: "Window", guest: { name: "Ruiz" },
    });
    expect((await eventsOf(v.id)).slice(2).sort()).toEqual(["created 1", "modified 2", "modified 2"]);
  });

  it("is all or nothing", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    await v.book({ date: DATE, time: "20:00", partySize: 4, tables: ["t2"] });
    const create = { clientId: "ruiz", time: "20:30", partySize: 2, tables: ["t2"] };
    const changes = [{ id: a.id, expectedVersion: 1, tables: ["t3"] }];
    expect(await v.apply({ date: DATE, changes, create: [create] })).toMatchObject({ status: 409, body: { code: "slot_taken" } });
    expect(await v.read(a.id)).toMatchObject({ tables: ["t1"], version: 1 });
    expect(await eventsOf(v.id)).toEqual(["created 1", "created 1"]);
  });

  it("refuses what an ordinary booking would be refused", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    const party = { clientId: "ruiz", time: "20:30", partySize: 2, tables: ["t2"] };
    const cases: [Record<string, unknown>, number, string][] = [
      [{ date: DATE, create: [{ ...party, time: "23:30" }] }, 400, "outside_hours"],
      [{ date: DATE, create: [{ ...party, time: "20:05" }] }, 400, "outside_hours"],
      [{ date: DATE, create: [{ ...party, partySize: 5 }] }, 400, "party_size_too_large"],
      [{ date: DATE, create: [{ ...party, tables: ["nope"] }] }, 400, "invalid_request"],
      [{ date: DATE, create: [{ ...party, tables: [] }] }, 409, "no_suitable_table"],
      [{ create: [party] }, 400, "invalid_request"],
      [{ changes: [] }, 400, "invalid_request"],
      [{ changes: [{ id: a.id, expectedVersion: 1, time: "21:00" }] }, 400, "invalid_request"],
      [{ date: "2026-01-01", changes: [{ id: a.id, expectedVersion: 1, tables: ["t2"] }] }, 400, "invalid_request"],
      [{ date: DATE, changes: [{ id: a.id, expectedVersion: 2, tables: ["t2"] }] }, 409, "reservation_changed"],
      [{ date: DATE, changes: [{ id: "nope", expectedVersion: 1, tables: ["t2"] }] }, 404, "reservation_not_found"],
      [{ date: DATE, changes: [{ id: a.id, expectedVersion: 1 }], cancel: [{ id: a.id, expectedVersion: 1 }] }, 400, "invalid_request"],
    ];
    for (const [body, status, code] of cases) {
      expect(await v.apply(body), JSON.stringify(body)).toMatchObject({ status, body: { code } });
    }
    expect(await eventsOf(v.id)).toEqual(["created 1"]);
  });

  it("names the party a refusal is about", async () => {
    const v = await seatingVenue("app", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    const stored = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    const late = { clientId: "late", time: "23:30", partySize: 2, tables: ["t2"] };
    expect(await v.apply({ date: DATE, changes: [], create: [late], cancel: [] })).toMatchObject({
      status: 400, body: { code: "outside_hours", details: { party: { clientId: "late" } } },
    });
    expect(await v.apply({ date: DATE, changes: [{ id: stored.id, expectedVersion: 7, tables: ["t2"] }], create: [], cancel: [] })).toMatchObject({
      status: 409, body: { code: "reservation_changed", details: { party: { id: stored.id } } },
    });
  });

  it("takes every plan the check takes, also one of more than 200 new parties", async () => {
    const room = Array.from({ length: 250 }, (_, i) => ({ id: `t${i}`, seats: 2 }));
    const v = await seatingVenue("app", room);
    const create = room.map(({ id }, i) => ({ clientId: `p${i}`, time: "20:00", partySize: 2, tables: [id] }));
    expect((await v.check({ date: DATE, parties: create })).body.problems).toEqual([]);
    const applied = await v.apply({ date: DATE, changes: [], create, cancel: [] });
    expect(applied.status).toBe(200);
    expect(applied.body.created).toHaveLength(250);
  });

  it("answers a repeat with what the first request did, and refuses the key for another plan", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    const b = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t3"] });
    const body = {
      date: DATE,
      changes: [{ id: a.id, expectedVersion: 1, tables: ["t2"] }, { id: b.id, expectedVersion: 1 }],
      create: [{ clientId: "ruiz", time: "20:30", partySize: 2, tables: ["t1"] }],
    };
    const first = await v.apply(body, "same-key");
    expect(first.body.changed).toEqual([{ id: a.id, version: 2 }]);
    expect(await v.apply(body, "same-key")).toEqual(first);
    expect(await v.apply({ ...body, create: [] }, "same-key")).toMatchObject({ status: 400, body: { code: "invalid_request" } });
    expect((await v.check({ date: DATE, parties: [] })).body.summary.parties).toBe(3);
  });

  it("undoes a plan with the opposite plan, a party without a table included", async () => {
    const v = await seatingVenue("plan", ROOM, { overbookingCeiling: 4 });
    for (const t of ROOM) await v.book({ date: DATE, time: "19:00", partySize: t.seats, tables: [t.id] });
    const loose = await v.book({ date: DATE, time: "20:00", partySize: 2 });
    expect(loose.tables).toEqual([]);
    const done = await v.apply({
      date: DATE,
      changes: [{ id: loose.id, expectedVersion: 1, tables: ["t1"], time: "21:00", durationMinutes: 60 }],
      create: [{ clientId: "ruiz", time: "21:00", partySize: 2, tables: ["t2"] }],
    });
    expect(done.status).toBe(200);
    const undone = await v.apply({
      date: DATE,
      changes: [{ id: loose.id, expectedVersion: 2, tables: [], time: "20:00", durationMinutes: 120 }],
      cancel: [{ id: done.body.created[0].id, expectedVersion: 1 }],
    });
    expect(undone.body).toMatchObject({ applied: true, cancelled: [{ id: done.body.created[0].id, version: 2 }] });
    expect(await v.read(loose.id)).toMatchObject({ tables: [], time: "20:00", durationMinutes: 120, version: 3 });
    expect((await v.read(done.body.created[0].id)).status).toBe("cancelled");
    expect((await eventsOf(v.id)).slice(-2).sort()).toEqual(["cancelled 2", "modified 3"]);
  });

  it("counts every party without a table of one plan against the allowance together", async () => {
    const v = await seatingVenue("plan", ROOM, { overbookingCeiling: 4 });
    const party = (clientId: string, partySize: number) => ({ clientId, time: "20:00", partySize, tables: [] });
    expect((await v.apply({ date: DATE, create: [party("a", 2), party("b", 3)] })).body.code).toBe("no_suitable_table");
    expect((await v.apply({ date: DATE, create: [party("a", 2), party("b", 2)] })).status).toBe(200);
  });

  it("adds no party with a key while the venue's switch is off, and still moves the ones it has", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    await db.update(venues).set({ enabled: false }).where(eq(venues.id, v.id));
    const create = [{ clientId: "ruiz", time: "20:30", partySize: 2, tables: ["t2"] }];
    expect(await v.apply({ date: DATE, create })).toMatchObject({ status: 403, body: { code: "venue_not_enabled" } });
    expect((await v.apply({ changes: [{ id: a.id, expectedVersion: 1, tables: ["t3"] }] })).status).toBe(200);
  });

  it("holds new parties to the limit of bookings per guest, counting those of the same plan", async () => {
    const v = await seatingVenue("plan", ROOM, { maxActivePerGuestPerDay: 1 });
    const party = (clientId: string, tables: string[]) => ({ clientId, time: "20:00", partySize: 2, tables, guest: { contact: "ruiz@example.com" } });
    expect((await v.apply({ date: DATE, create: [party("a", ["t1"]), party("b", ["t2"])] })).body.code).toBe("guest_booking_limit");
    expect((await v.apply({ date: DATE, create: [party("a", ["t1"])] })).status).toBe(200);
  });

  it("never blocks or is blocked for good by bookings made at the same time", async () => {
    const v = await seatingVenue("plan", ROOM);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    const guest = { name: "Ruiz", contact: "ruiz@example.com" };
    const answers = await Promise.all([
      v.apply({ date: DATE, changes: [{ id: a.id, expectedVersion: 1, tables: ["t2"] }], create: [{ clientId: "r", time: "20:00", partySize: 2, tables: ["t3"], guest }] }),
      ...Array.from({ length: 6 }, () => v.send("/reservations", { date: DATE, time: "20:00", partySize: 2, guest })),
    ]);
    for (const { status } of answers) expect([200, 409]).toContain(status);
    expect((await v.check({ date: DATE, parties: [] })).body.problems).toEqual([]);
  });
});

describe("who gets an email", () => {
  beforeEach(() => {
    mail.sent.length = 0;
  });
  const on = { notificationsEnabled: true, resendApiKey: "re_test", fromEmail: "book@example.com", noticeAddress: "" };
  const guest = (name: string) => ({ name, contact: `${name}@example.com` });
  /** Emails go out after the answer, so this waits for the ones expected and then a moment for any that should not come. */
  async function settled(count: number) {
    await vi.waitFor(() => expect(mail.sent.length).toBeGreaterThanOrEqual(count));
    await new Promise((resolve) => setTimeout(resolve, 100));
    return mail.sent.map((m) => m.to.split("@")[0]).sort();
  }

  it("writes to a guest whose time or party size changed, to a new one and to a cancelled one, and to nobody else", async () => {
    const v = await seatingVenue("mail", [...ROOM, { id: "t4", seats: 4 }, { id: "t5", seats: 4 }], on);
    const booked: Record<string, ReservationBody> = {};
    for (const [i, name] of ["table", "stay", "time", "size", "gone"].entries()) {
      booked[name] = await v.book({ date: DATE, time: "19:00", partySize: 2, tables: [`t${i + 1}`], guest: guest(name) });
    }
    await settled(5);
    mail.sent.length = 0;
    const at = (name: string) => ({ id: booked[name].id, expectedVersion: 1 });
    const body = {
      date: DATE,
      changes: [{ ...at("table"), tables: ["t2"] }, { ...at("stay"), tables: ["t1"], durationMinutes: 60 }, { ...at("time"), time: "21:00" }, { ...at("size"), partySize: 3 }],
      create: [{ clientId: "n", time: "21:00", partySize: 2, tables: ["t5"], guest: guest("new") }],
      cancel: [at("gone")],
    };
    expect((await v.apply(body, "mail-key")).status).toBe(200);
    expect(await settled(4)).toEqual(["gone", "new", "size", "time"]);
    expect((await v.apply(body, "mail-key")).status).toBe(200);
    expect(await settled(4)).toEqual(["gone", "new", "size", "time"]);
  });

  it("tells nobody of a cancellation when the plan replaces a reservation by a joined party, and erasing a member's contact erases that party", async () => {
    const v = await seatingVenue("mail", ROOM, on);
    const lee = await v.book({ date: DATE, time: "20:00", partySize: 1, tables: ["t1"], guest: guest("lee") });
    await settled(1);
    mail.sent.length = 0;
    const joined = { members: [{ name: "lee", contact: "lee@example.com", partySize: 1 }, { name: "Kim", partySize: 1 }] };
    const saved = await v.apply({
      date: DATE,
      create: [{ clientId: "j", time: "20:00", partySize: 2, tables: ["t1"], guest: { name: "lee · Kim" }, joined }],
      cancel: [{ id: lee.id, expectedVersion: 1, replaced: true }],
    });
    expect(saved.status).toBe(200);
    expect(await settled(0)).toEqual([]);
    const id = saved.body.created[0]?.id ?? "";
    await addKey(db, `admin-${v.id}`, "admin", [v.id], "admin");
    expect((await v.send("/erasure", { guestId: "lee@example.com" }, undefined, `admin-${v.id}`)).status).toBe(200);
    const [row] = await db.select().from(reservations).where(eq(reservations.id, id));
    expect(row).toMatchObject({ erased: true, guestName: "", joined: null });
  });

  it("no longer writes when an ordinary change only moves the table", async () => {
    const v = await seatingVenue("mail", ROOM, on);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"], guest: guest("lee") });
    await settled(1);
    await v.send(`/reservations/${a.id}/modify`, { tables: ["t2"], time: "20:00", partySize: 2 });
    expect(await settled(1)).toEqual(["lee"]);
    await v.send(`/reservations/${a.id}/modify`, { time: "20:30" });
    expect(await settled(2)).toEqual(["lee", "lee"]);
    expect(await db.select().from(sentEmails).where(and(eq(sentEmails.venueId, v.id), eq(sentEmails.version, 2)))).toEqual([]);
  });
});
