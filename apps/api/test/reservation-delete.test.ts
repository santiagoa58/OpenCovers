import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, reservations, selfServiceLinks, services, tableAllocations, tables, tombstones, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { addMembership } from "../src/lib/memberships";
import { cancelReservation, createReservation, setStatus, sha256Hex } from "../src/lib/reservations";
import { reissueLink } from "../src/lib/self-service";
import { addDays, localDateTime } from "../src/lib/time";
import { at } from "./clock";
import { json } from "./json";
import { must } from "./must";

// C91, ADR-0037: a cancelled or no-show reservation can be deleted for good, by an admin.
const TZ = "Europe/Madrid";
const TOMORROW = addDays(localDateTime(new Date(), TZ).date, 1);
const GUEST = { guestName: "Window party", guestContact: "window.party@example.com" };

let count = 0;
const next = () => ++count;
const key = () => `rd-${next()}`;

async function seedVenue() {
  const venueId = `rd-${next()}`;
  await db.insert(venues).values({ id: venueId, name: "Casa", timezone: TZ, enabled: true, noticeAddress: "casa@example.com" });
  await db.insert(services).values({ venueId, name: "all day", openStart: "00:00", openEnd: "00:00" });
  await db.insert(tables).values([
    { id: "t1", venueId, name: "T1", seats: 4 },
    { id: "t2", venueId, name: "T2", seats: 4 },
  ]);
  return venueId;
}

async function book(venueId: string, time = "12:00", table = "t1") {
  const created = await createReservation(db, venueId, { date: TOMORROW, time, partySize: 2, tableIds: [table], ...GUEST }, `create-${venueId}-${time}-${table}`);
  if (!created.ok) throw new Error(`create failed: ${created.code}`);
  return created.id;
}

async function cancelled(venueId: string, time = "12:00") {
  const id = await book(venueId, time);
  done(await cancelReservation(db, venueId, id, key(), null));
  return id;
}

async function noShow(venueId: string) {
  const id = await book(venueId, "13:00", "t2");
  const marked = await at(`${TOMORROW}T21:30:00Z`, () => setStatus(db, venueId, id, "no_show", key(), null));
  done(marked);
  return id;
}

async function session(venueId: string, role: "admin" | "write" | "read") {
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `rd-${next()}@example.com`, password: "password123" },
    asResponse: true,
  });
  const { user } = await json<{ user: { id: string } }>(res.clone());
  await addMembership(db, user.id, venueId, role);
  return { cookie: must(res.headers.get("set-cookie"), "the session cookie"), origin: "http://localhost:3000" };
}

async function apiKey(venueId: string, role: "admin" | "write" | "read") {
  const secret = `rd-key-${next()}`;
  await addKey(db, secret, `rd-principal-${count}`, [venueId], role);
  return { apikey: secret };
}

function remove(venueId: string, id: string, who: Record<string, string>, idempotencyKey: string | null = key()) {
  return app.request(`/v1/venues/${venueId}/reservations/${id}`, {
    method: "DELETE",
    headers: { ...who, ...(idempotencyKey === null ? {} : { "Idempotency-Key": idempotencyKey }) },
  });
}

/** A write that must have worked. */
function done(result: { ok: boolean }) {
  expect(result.ok).toBe(true);
}

const rowOf = async (id: string) => (await db.select().from(reservations).where(eq(reservations.id, id)))[0];
const eventsOf = async (id: string) =>
  (await db.select().from(events).where(eq(events.reservationId, id)).orderBy(events.id)).map((e) => ({ type: e.type, version: e.version, tombstoneHash: e.tombstoneHash }));

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, self_service_links, reservations, guest_audit, guests, grants, api_keys, services, tables, venue_memberships, session, account, verification, "user", venues RESTART IDENTITY CASCADE`,
  );
});

describe("deleting a reservation (C91)", () => {
  it("deletes a cancelled reservation with everything that holds its guest's data, and tells the feed", async () => {
    const v = await seedVenue();
    const id = await book(v);
    done(await reissueLink(db, v, id, key()));
    done(await cancelReservation(db, v, id, key(), null));
    const admin = await session(v, "admin");

    const res = await remove(v, id, admin);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, version: 3 });

    expect(await rowOf(id)).toBeUndefined();
    expect(await db.select().from(tableAllocations).where(eq(tableAllocations.reservationId, id))).toEqual([]);
    expect(await db.select().from(selfServiceLinks).where(eq(selfServiceLinks.reservationId, id))).toEqual([]);
    const hash = await sha256Hex(id);
    expect((await db.select().from(tombstones).where(eq(tombstones.reservationId, id)))[0]?.hash).toBe(hash);
    expect(await eventsOf(id)).toEqual([
      { type: "created", version: 1, tombstoneHash: null },
      { type: "cancelled", version: 2, tombstoneHash: null },
      { type: "deleted", version: 3, tombstoneHash: hash },
    ]);
    const feed = await json<{ events: { type: string; reservationId: string; tombstoneHash?: string }[] }>(
      await app.request(`/v1/venues/${v}/events`, { headers: admin }),
    );
    expect(feed.events.at(-1)).toMatchObject({ type: "deleted", reservationId: id, tombstoneHash: hash });
    // Nothing of the venue still holds the guest's name or contact for it.
    const leftover = await db.execute(sql`select 1 from reservations where venue_id = ${v} and (guest_name = ${GUEST.guestName} or guest_contact = ${GUEST.guestContact})`);
    expect(leftover.rows).toEqual([]);

    expect((await app.request(`/v1/venues/${v}/reservations/${id}`, { headers: admin })).status).toBe(404);
    const agenda = await json<{ reservations?: unknown[] }>(await app.request(`/v1/venues/${v}/agenda?date=${TOMORROW}`, { headers: admin }));
    expect(JSON.stringify(agenda)).not.toContain(id);
  });

  it("deletes a no-show, and frees nothing else", async () => {
    const v = await seedVenue();
    const id = await noShow(v);
    const kept = await book(v, "20:00");
    const res = await remove(v, id, await session(v, "admin"));
    expect(res.status).toBe(200);
    expect(await rowOf(id)).toBeUndefined();
    expect((await rowOf(kept))?.status).toBe("booked");
  });

  it("refuses a booked, seated or attended reservation with invalid_transition and changes nothing", async () => {
    const v = await seedVenue();
    const admin = await session(v, "admin");
    const booked = await book(v, "12:00");
    const seated = await book(v, "15:00");
    const attended = await book(v, "18:00");
    await at(`${TOMORROW}T21:30:00Z`, async () => {
      done(await setStatus(db, v, seated, "seated", key(), null));
      done(await setStatus(db, v, attended, "seated", key(), null));
      done(await setStatus(db, v, attended, "attended", key(), null));
    });
    for (const id of [booked, seated, attended]) {
      const before = await rowOf(id);
      const res = await remove(v, id, admin);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "invalid_transition" });
      expect(await rowOf(id)).toEqual(before);
      expect((await eventsOf(id)).map((e) => e.type)).not.toContain("deleted");
    }
  });

  it("answers not found for another venue's reservation, an unknown one and one already deleted", async () => {
    const v = await seedVenue();
    const other = await seedVenue();
    const theirs = await cancelled(other);
    const admin = await session(v, "admin");
    const res = await remove(v, theirs, admin);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "reservation_not_found" });
    expect(await rowOf(theirs)).toBeDefined();
    expect((await remove(v, "no-such-reservation", admin)).status).toBe(404);

    const mine = await cancelled(v);
    expect((await remove(v, mine, admin)).status).toBe(200);
    expect((await remove(v, mine, admin)).status).toBe(404);
  });

  it("is admin only: a read or write key or session is refused and nothing is deleted; an admin key deletes", async () => {
    const v = await seedVenue();
    const id = await cancelled(v);
    for (const who of [await session(v, "write"), await session(v, "read"), await apiKey(v, "write"), await apiKey(v, "read")]) {
      const res = await remove(v, id, who);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "forbidden" });
      expect(await rowOf(id)).toBeDefined();
    }
    const res = await remove(v, id, await apiKey(v, "admin"));
    expect(res.status).toBe(200);
    expect(await rowOf(id)).toBeUndefined();
    const [deleted] = (await db.select().from(events).where(eq(events.reservationId, id))).filter((e) => e.type === "deleted");
    expect(deleted?.channel).toBe("api");
  });

  it("needs an idempotency key, answers a repeat the same and refuses the key for another reservation", async () => {
    const v = await seedVenue();
    const admin = await session(v, "admin");
    const id = await cancelled(v, "12:00");
    const otherId = await cancelled(v, "14:00");
    expect((await remove(v, id, admin, null)).status).toBe(400);
    expect(await rowOf(id)).toBeDefined();

    const first = await remove(v, id, admin, "same-key");
    const again = await remove(v, id, admin, "same-key");
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    expect((await eventsOf(id)).filter((e) => e.type === "deleted")).toHaveLength(1);

    const reused = await remove(v, otherId, admin, "same-key");
    expect(reused.status).toBe(400);
    expect(await rowOf(otherId)).toBeDefined();
  });

  it("does not book the reservation again when the key that created it is sent again", async () => {
    const v = await seedVenue();
    const admin = await session(v, "admin");
    const create = () =>
      app.request(`/v1/venues/${v}/reservations`, {
        method: "POST",
        headers: { ...admin, "content-type": "application/json", "Idempotency-Key": "the-create" },
        body: JSON.stringify({ date: TOMORROW, time: "12:00", partySize: 2, tables: ["t1"], guest: { name: GUEST.guestName } }),
      });
    const { id } = await json<{ id: string }>(await create());
    done(await cancelReservation(db, v, id, key(), null));
    expect((await remove(v, id, admin)).status).toBe(200);
    const replay = await create();
    expect(replay.status).toBe(404);
    expect(await replay.json()).toMatchObject({ code: "reservation_not_found" });
    expect(await rowOf(id)).toBeUndefined();
  });
});
