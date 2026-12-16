// C80: taking a seat from the waitlist back (ADR-0029). The walk-in is cancelled and the entry waits again, together.
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, idempotencyKeys, reservations, services, tableAllocations, tables, tombstones, venues, waitlist } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";

let venueCounter = 0;

async function seedVenue(tableCount = 2) {
  const venueId = `unseat-${++venueCounter}`;
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id: venueId, timezone: "Europe/Madrid" });
  await db.insert(services).values([{ venueId, name: "all", openStart: "00:00", openEnd: "24:00" }]);
  await db.insert(tables).values(Array.from({ length: tableCount }, (_, i) => ({ id: `${i + 1}`, venueId, name: `T${i + 1}`, seats: 4 })));
  await addKey(db, `write-${venueId}`, "writer", [venueId], "write");
  await addKey(db, `read-${venueId}`, "reader", [venueId], "read");
  return venueId;
}

function post(venueId: string, path: string, key: string | undefined, body?: unknown, apikey = `write-${venueId}`) {
  return app.request(`/v1/venues/${venueId}${path}`, {
    method: "POST",
    headers: {
      apikey,
      "content-type": "application/json",
      ...(key === undefined ? {} : { "Idempotency-Key": key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const codeOf = async (res: Response) => ((await res.json()) as { code: string }).code;

async function addEntry(venueId: string, name: string) {
  const res = await post(venueId, "/waitlist", undefined, { partySize: 2, guest: { name } });
  expect(res.status).toBe(201);
  const { entries } = (await res.json()) as { entries: { id: string; guestName: string }[] };
  return entries.find((e) => e.guestName === name)?.id as string;
}

async function seat(venueId: string, entryId: string, key: string) {
  const res = await post(venueId, `/waitlist/${entryId}/seat`, key);
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

const entryRow = async (id: string) => (await db.select().from(waitlist).where(eq(waitlist.id, id)))[0];
const bookingRow = async (id: string) => (await db.select().from(reservations).where(eq(reservations.id, id)))[0];
const eventsOf = async (venueId: string, reservationId: string) =>
  db.select().from(events).where(and(eq(events.venueId, venueId), eq(events.reservationId, reservationId))).orderBy(events.id);
const allocationsOf = async (reservationId: string) =>
  db.select().from(tableAllocations).where(eq(tableAllocations.reservationId, reservationId));

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, guest_audit, guests, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

describe("C80: unseat puts a seated waitlist entry back", () => {
  it("cancels the walk-in, frees its table and puts the entry back in its place in the queue", async () => {
    const venueId = await seedVenue();
    const first = await addEntry(venueId, "Ana");
    const second = await addEntry(venueId, "Bea");
    const created = (await entryRow(first)).createdAt;
    const reservationId = await seat(venueId, first, "seat-1");
    expect((await allocationsOf(reservationId)).length).toBe(1);

    const res = await post(venueId, `/waitlist/${first}/unseat`, "unseat-1");
    expect(res.status).toBe(200);
    const { entries } = (await res.json()) as { entries: { id: string; status: string }[] };
    // Oldest first: the party that was seated by mistake is ahead of the one that joined after it.
    expect(entries.map((e) => e.id)).toEqual([first, second]);
    expect(entries.every((e) => e.status === "waiting")).toBe(true);

    const entry = await entryRow(first);
    expect(entry.status).toBe("waiting");
    expect(entry.createdAt).toEqual(created);
    const booking = await bookingRow(reservationId);
    expect(booking.status).toBe("cancelled");
    expect(booking.version).toBe(2);
    expect(await allocationsOf(reservationId)).toEqual([]);
    expect((await db.select().from(tombstones).where(eq(tombstones.reservationId, reservationId))).length).toBe(1);

    // The cancel is the reservation's own write: one event with the next version, and the key stored for it.
    const log = await eventsOf(venueId, reservationId);
    expect(log.map((e) => [e.type, e.version])).toEqual([["created", 1], ["cancelled", 2]]);
    const key = (await db.select().from(idempotencyKeys).where(and(eq(idempotencyKeys.venueId, venueId), eq(idempotencyKeys.key, "unseat-1"))))[0];
    expect(key).toMatchObject({ kind: "cancel", reservationId, version: 2 });
  });

  it("lets the entry be seated again, as a new walk-in", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    const firstSeat = await seat(venueId, id, "seat-1");
    expect((await post(venueId, `/waitlist/${id}/unseat`, "unseat-1")).status).toBe(200);
    const secondSeat = await seat(venueId, id, "seat-2");
    expect(secondSeat).not.toBe(firstSeat);
    expect((await entryRow(id)).status).toBe("seated");
    expect((await bookingRow(secondSeat)).status).toBe("seated");
    expect((await bookingRow(firstSeat)).status).toBe("cancelled");
  });

  it("returns the same answer for a repeat of the key and writes once", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    const reservationId = await seat(venueId, id, "seat-1");
    const first = await post(venueId, `/waitlist/${id}/unseat`, "unseat-1");
    const again = await post(venueId, `/waitlist/${id}/unseat`, "unseat-1");
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    expect((await eventsOf(venueId, reservationId)).length).toBe(2);
    expect((await bookingRow(reservationId)).version).toBe(2);
  });

  it("unseats once when the same key is sent concurrently", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    const reservationId = await seat(venueId, id, "seat-1");
    const answers = await Promise.all(Array.from({ length: 4 }, () => post(venueId, `/waitlist/${id}/unseat`, "race")));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await eventsOf(venueId, reservationId)).filter((e) => e.type === "cancelled").length).toBe(1);
  });

  it("unseats once when different keys race, and the others change nothing", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    const reservationId = await seat(venueId, id, "seat-1");
    const answers = await Promise.all(["a", "b", "c"].map((key) => post(venueId, `/waitlist/${id}/unseat`, key)));
    const statuses = answers.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409]);
    expect((await eventsOf(venueId, reservationId)).filter((e) => e.type === "cancelled").length).toBe(1);
    expect((await entryRow(id)).status).toBe("waiting");
  });

  it("requires the key", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    await seat(venueId, id, "seat-1");
    const res = await post(venueId, `/waitlist/${id}/unseat`, undefined);
    expect(res.status).toBe(400);
    expect(await codeOf(res)).toBe("invalid_request");
    expect((await entryRow(id)).status).toBe("seated");
  });

  it("refuses an entry that is not seated and stores no key", async () => {
    const venueId = await seedVenue();
    const waiting = await addEntry(venueId, "Ana");
    const res = await post(venueId, `/waitlist/${waiting}/unseat`, "k-waiting");
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toBe("invalid_transition");

    const removed = await addEntry(venueId, "Bea");
    expect((await post(venueId, `/waitlist/${removed}/cancel`, undefined)).status).toBe(200);
    const gone = await post(venueId, `/waitlist/${removed}/unseat`, "k-cancelled");
    expect(gone.status).toBe(409);
    expect(await codeOf(gone)).toBe("invalid_transition");

    const stored = await db.select().from(idempotencyKeys).where(eq(idempotencyKeys.venueId, venueId));
    expect(stored.map((k) => k.key)).toEqual([]);
    // A refused unseat leaves its key free: it seats and then unseats the entry later.
    await seat(venueId, waiting, "k-waiting");
  });

  it("refuses once the visit has ended or the walk-in was cancelled, and changes nothing", async () => {
    const venueId = await seedVenue();
    const ended = await addEntry(venueId, "Ana");
    const endedBooking = await seat(venueId, ended, "seat-1");
    expect((await post(venueId, `/reservations/${endedBooking}/status`, "end-1", { status: "attended" })).status).toBe(200);
    const afterEnd = await post(venueId, `/waitlist/${ended}/unseat`, "unseat-ended");
    expect(afterEnd.status).toBe(409);
    expect(await codeOf(afterEnd)).toBe("invalid_transition");
    expect((await entryRow(ended)).status).toBe("seated");
    expect((await bookingRow(endedBooking)).status).toBe("attended");

    const cancelled = await addEntry(venueId, "Bea");
    const cancelledBooking = await seat(venueId, cancelled, "seat-2");
    expect((await post(venueId, `/reservations/${cancelledBooking}/cancel`, "cancel-2")).status).toBe(200);
    const afterCancel = await post(venueId, `/waitlist/${cancelled}/unseat`, "unseat-cancelled");
    expect(afterCancel.status).toBe(409);
    expect(await codeOf(afterCancel)).toBe("invalid_transition");
    expect((await entryRow(cancelled)).status).toBe("seated");
    // The key of that direct cancel is not an unseat of the entry.
    const reused = await post(venueId, `/waitlist/${cancelled}/unseat`, "cancel-2");
    expect(reused.status).toBe(400);
    expect(await codeOf(reused)).toBe("invalid_request");
    expect((await entryRow(cancelled)).status).toBe("seated");
  });

  it("refuses a key that belongs to another write", async () => {
    const venueId = await seedVenue(3);
    const a = await addEntry(venueId, "Ana");
    const b = await addEntry(venueId, "Bea");
    const bookingA = await seat(venueId, a, "seat-a");
    const bookingB = await seat(venueId, b, "seat-b");
    // The seat's own key, and the key of another entry's unseat.
    const seatKey = await post(venueId, `/waitlist/${a}/unseat`, "seat-a");
    expect(seatKey.status).toBe(400);
    expect(await codeOf(seatKey)).toBe("invalid_request");
    expect((await post(venueId, `/waitlist/${a}/unseat`, "unseat-a")).status).toBe(200);
    const other = await post(venueId, `/waitlist/${b}/unseat`, "unseat-a");
    expect(other.status).toBe(400);
    expect(await codeOf(other)).toBe("invalid_request");
    expect((await entryRow(b)).status).toBe("seated");
    expect((await bookingRow(bookingB)).status).toBe("seated");
    expect((await bookingRow(bookingA)).status).toBe("cancelled");
  });

  it("answers not found for an unknown entry and for an entry of another venue", async () => {
    const venueId = await seedVenue();
    const otherVenue = await seedVenue();
    const theirs = await addEntry(otherVenue, "Ana");
    const theirBooking = await seat(otherVenue, theirs, "seat-1");

    const unknown = await post(venueId, "/waitlist/no-such-entry/unseat", "k1");
    expect(unknown.status).toBe(404);
    expect(await codeOf(unknown)).toBe("waitlist_entry_not_found");
    const foreign = await post(venueId, `/waitlist/${theirs}/unseat`, "k2");
    expect(foreign.status).toBe(404);
    expect(await codeOf(foreign)).toBe("waitlist_entry_not_found");
    expect((await entryRow(theirs)).status).toBe("seated");
    expect((await bookingRow(theirBooking)).status).toBe("seated");
  });

  it("is refused for the read role", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    await seat(venueId, id, "seat-1");
    const res = await post(venueId, `/waitlist/${id}/unseat`, "k1", undefined, `read-${venueId}`);
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("forbidden");
    expect((await entryRow(id)).status).toBe("seated");
  });

  it("a repeat of the seat's key after an unseat still names the walk-in it made", async () => {
    const venueId = await seedVenue();
    const id = await addEntry(venueId, "Ana");
    const reservationId = await seat(venueId, id, "seat-1");
    expect((await post(venueId, `/waitlist/${id}/unseat`, "unseat-1")).status).toBe(200);
    const replay = await post(venueId, `/waitlist/${id}/seat`, "seat-1");
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ id: reservationId, status: "cancelled" });
    // Nothing was written by the replay: the entry still waits.
    expect((await entryRow(id)).status).toBe("waiting");
  });
});
