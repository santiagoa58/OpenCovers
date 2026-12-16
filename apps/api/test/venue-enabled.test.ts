import { count, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.PUBLIC_CHALLENGE_SECRET = "test-secret-for-the-venue-switch";
  process.env.PUBLIC_POW_DIFFICULTY = "0";
});

import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, guests, idempotencyKeys, reservations, services, tableAllocations, tables, venues, waitlist } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { addMembership } from "../src/lib/memberships";
import { challengeConfigFromEnv, issueChallenge, solve } from "../src/lib/public-challenge";
import { saturdayAhead } from "./dates";
import { at } from "./clock";

// C82, ADR-0030: the venue's `enabled` switch decides whether an API key may add a reservation.
const DATE = saturdayAhead();
const REFUSED = { code: "venue_not_enabled", message: "venue_not_enabled", retryable: false };
const challengeConfig = challengeConfigFromEnv();

let venueCount = 0;
let counter = 0;

type Who = { apikey: string; "x-opencovers-channel"?: string } | { cookie: string };

/** A venue open all day with four tables of four. `enabled` is off, as a new venue's is. */
async function seedVenue(enabled = false) {
  const id = `ve-${++venueCount}`;
  await db.insert(venues).values({ id, name: "Casa", timezone: "Europe/Madrid", enabled, noticeAddress: enabled ? "casa@example.com" : "" });
  await db.insert(services).values({ venueId: id, name: "all day", openStart: "00:00", openEnd: "00:00" });
  await db.insert(tables).values([1, 2, 3, 4].map((i) => ({ id: `t${i}`, venueId: id, name: `T${i}`, seats: 4 })));
  await addKey(db, `${id}-write`, `agent-${id}`, [id], "write");
  await addKey(db, `${id}-admin`, `boss-${id}`, [id], "admin");
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `ve-${++counter}@example.com`, password: "password123" },
    asResponse: true,
  });
  const { user } = (await res.clone().json()) as { user: { id: string } };
  await addMembership(db, user.id, id, "admin");
  return {
    id,
    key: { apikey: `${id}-write` } as Who,
    mcp: { apikey: `${id}-write`, "x-opencovers-channel": "mcp" } as Who,
    adminKey: { apikey: `${id}-admin` } as Who,
    staff: { cookie: res.headers.get("set-cookie") as string } as Who,
  };
}

type Venue = Awaited<ReturnType<typeof seedVenue>>;

function send(v: Venue, who: Who, method: string, path: string, body?: unknown, idem: string = crypto.randomUUID()) {
  return app.request(`/v1/venues/${v.id}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost:3000", "Idempotency-Key": idem, ...who },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const booking = (extra: Record<string, unknown> = {}) => ({ date: DATE, time: "20:00", partySize: 2, guest: { name: "Ana", contact: `g${++counter}@example.com` }, ...extra });

async function written(venueId: string) {
  const n = async (table: typeof reservations | typeof events | typeof idempotencyKeys | typeof tableAllocations | typeof guests) =>
    (await db.select({ n: count() }).from(table).where(eq(table.venueId, venueId)))[0].n;
  return {
    reservations: await n(reservations),
    allocations: await n(tableAllocations),
    keys: await n(idempotencyKeys),
    events: await n(events),
    guests: await n(guests),
  };
}

const NOTHING = { reservations: 0, allocations: 0, keys: 0, events: 0, guests: 0 };

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, guest_audit, guests, grants, api_keys, services, tables, venue_online_booking, venue_memberships, session, account, verification, "user", venues RESTART IDENTITY CASCADE`,
  );
});

describe("a key cannot add a reservation while the venue's switch is off (C82)", () => {
  it("refuses a create by a write key, an admin key and a key that says it is the MCP server, and writes nothing", async () => {
    const v = await seedVenue();
    for (const who of [v.key, v.adminKey, v.mcp]) {
      const res = await send(v, who, "POST", "/reservations", booking());
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual(REFUSED);
    }
    expect(await written(v.id)).toEqual(NOTHING);
  });

  it("refuses a walk-in and the seat of a waitlist entry, and the entry keeps waiting", async () => {
    const v = await seedVenue();
    const walkIn = await send(v, v.key, "POST", "/reservations/walk-in", { partySize: 2 });
    expect(walkIn.status).toBe(403);
    expect(await walkIn.json()).toEqual(REFUSED);

    // A key may still put a party on the list. Seating it would make the reservation.
    const added = await send(v, v.key, "POST", "/waitlist", { partySize: 2, guest: { name: "Luis" } });
    expect(added.status).toBe(201);
    const [entry] = ((await added.json()) as { entries: { id: string }[] }).entries;
    const seatKey = crypto.randomUUID();
    const seat = await send(v, v.key, "POST", `/waitlist/${entry.id}/seat`, undefined, seatKey);
    expect(seat.status).toBe(403);
    expect(await seat.json()).toEqual(REFUSED);
    expect((await db.select().from(waitlist).where(eq(waitlist.id, entry.id)))[0].status).toBe("waiting");
    expect(await written(v.id)).toMatchObject({ reservations: 0, allocations: 0, events: 0 });

    // The same key seats it once staff do it, or once the switch is on: the refusal stored nothing.
    expect((await send(v, v.staff, "POST", `/waitlist/${entry.id}/seat`, undefined, seatKey)).status).toBe(200);
  });

  it("answers the same whatever else is wrong with the request, except a body it cannot read", async () => {
    const v = await seedVenue();
    const taken = await send(v, v.staff, "POST", "/reservations", booking({ tables: ["t1"] }));
    expect(taken.status).toBe(200);
    for (const body of [
      booking({ tables: ["t1"] }), // taken
      booking({ tables: ["nope"] }), // unknown table
      booking({ partySize: 99 }), // too large
      booking({ date: "2020-01-01" }), // long past
    ]) {
      const res = await send(v, v.key, "POST", "/reservations", body);
      expect(await res.json()).toEqual(REFUSED);
    }
    const malformed = await send(v, v.key, "POST", "/reservations", { date: DATE });
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { code: string }).code).toBe("invalid_request");
  });

  it("stores no idempotency key for a refused create, so the same key books once the switch is on", async () => {
    const v = await seedVenue();
    const idem = crypto.randomUUID();
    const body = booking();
    expect((await send(v, v.key, "POST", "/reservations", body, idem)).status).toBe(403);
    const on = await send(v, v.staff, "PUT", "/config", { enabled: true, noticeAddress: "casa@example.com" });
    expect(on.status).toBe(200);
    const res = await send(v, v.key, "POST", "/reservations", body, idem);
    expect(res.status).toBe(200);
    expect(await written(v.id)).toMatchObject({ reservations: 1, keys: 1 });
  });
});

describe("who the switch does not stop (C82)", () => {
  it("lets staff book, take a walk-in and seat the waitlist with the switch off", async () => {
    const v = await seedVenue();
    expect((await send(v, v.staff, "POST", "/reservations", booking())).status).toBe(200);
    expect((await send(v, v.staff, "POST", "/reservations/walk-in", { partySize: 2 })).status).toBe(200);
    const added = await send(v, v.staff, "POST", "/waitlist", { partySize: 2 });
    const [entry] = ((await added.json()) as { entries: { id: string }[] }).entries;
    expect((await send(v, v.staff, "POST", `/waitlist/${entry.id}/seat`)).status).toBe(200);
    expect(await written(v.id)).toMatchObject({ reservations: 3 });
  });

  it("lets the venue's own booking page book with the switch off, because that page has its own switch", async () => {
    const v = await seedVenue();
    const online = await send(v, v.staff, "PUT", "/online-booking", { enabled: true });
    expect(online.status).toBe(200);
    const { bookingKey } = (await online.json()) as { bookingKey: string };
    const challenge = issueChallenge(challengeConfig, bookingKey, Date.now() - 10_000);
    const res = await app.request(`/v1/public/${bookingKey}/reservations`, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ ...booking(), challenge, solution: solve(challenge) }),
    });
    expect(res.status).toBe(200);
    expect((await db.select().from(venues).where(eq(venues.id, v.id)))[0].enabled).toBe(false);
  });

  it("lets a key read, and change or cancel what is already booked, with the switch off", async () => {
    const v = await seedVenue();
    const made = await send(v, v.staff, "POST", "/reservations", booking());
    const { id } = (await made.json()) as { id: string };
    expect((await send(v, v.key, "GET", `/availability?date=${DATE}&partySize=2`)).status).toBe(200);
    expect((await send(v, v.key, "GET", `/reservations/${id}`)).status).toBe(200);
    expect((await send(v, v.key, "POST", `/reservations/${id}/modify`, { partySize: 3 })).status).toBe(200);
    // A party is seated on its own day.
    expect((await at(`${DATE}T12:00:00Z`, () => send(v, v.key, "POST", `/reservations/${id}/status`, { status: "seated" }))).status).toBe(200);
    expect((await send(v, v.key, "POST", `/reservations/${id}/status`, { status: "booked" })).status).toBe(200);
    expect((await send(v, v.key, "POST", `/reservations/${id}/cancel`)).status).toBe(200);
  });
});

describe("turning the switch on and off (C82)", () => {
  it("lets keys book once it is on, by a plain key and through the MCP channel", async () => {
    const v = await seedVenue(true);
    expect((await send(v, v.key, "POST", "/reservations", booking())).status).toBe(200);
    expect((await send(v, v.mcp, "POST", "/reservations", booking())).status).toBe(200);
    expect((await send(v, v.key, "POST", "/reservations/walk-in", { partySize: 2 })).status).toBe(200);
  });

  it("refuses new creates again once it is off, while a repeat of an earlier create still returns that reservation", async () => {
    const v = await seedVenue(true);
    const idem = crypto.randomUUID();
    const body = booking();
    const first = await send(v, v.key, "POST", "/reservations", body, idem);
    expect(first.status).toBe(200);
    const made = (await first.json()) as { id: string; version: number };

    expect((await send(v, v.staff, "PUT", "/config", { enabled: false })).status).toBe(200);
    const again = await send(v, v.key, "POST", "/reservations", booking());
    expect(again.status).toBe(403);
    expect(await again.json()).toEqual(REFUSED);
    const replay = await send(v, v.key, "POST", "/reservations", body, idem);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ id: made.id, version: made.version });
    expect(await written(v.id)).toMatchObject({ reservations: 1 });
  });

  it("is each venue's own: a key for two venues books only where the switch is on", async () => {
    const on = await seedVenue(true);
    const off = await seedVenue();
    await addKey(db, "ve-both", "agent-both", [on.id, off.id], "write");
    const both = { apikey: "ve-both" };
    expect((await send(on, both, "POST", "/reservations", booking())).status).toBe(200);
    const refused = await send(off, both, "POST", "/reservations", booking());
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual(REFUSED);
    // A key with no grant for the venue learns nothing of its switch.
    const stranger = await send(off, on.key, "POST", "/reservations", booking());
    expect(stranger.status).toBe(404);
    expect(((await stranger.json()) as { code: string }).code).toBe("venue_not_found");
  });
});
