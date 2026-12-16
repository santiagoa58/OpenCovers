import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, reservations, services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { addDays, nowInTimezone } from "../src/lib/time";
import type { ReservationBody } from "./api-body";
import { json } from "./json";

let requestCounter = 0;
let venueCounter = 0;

/** A fixed-offset zone where it is about 10:00 now, so a 22:00 booking today is still ahead and yesterday's is past. */
function daytimeZone(): string {
  const offset = ((10 - new Date().getUTCHours() + 36) % 24) - 12;
  return offset === 0 ? "UTC" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

async function seedVenue() {
  const venueId = `due-${Date.now()}-${++venueCounter}`;
  const timezone = daytimeZone();
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id: venueId, timezone });
  await db.insert(services).values([{ venueId, name: "dinner", openStart: "00:00", openEnd: "23:45" }]);
  await db.insert(tables).values([
    { id: "1", venueId, name: "T1", seats: 4 },
    { id: "2", venueId, name: "T2", seats: 4 },
  ]);
  await addKey(db, `write-${venueId}`, "writer", [venueId], "write");
  return { venueId, today: nowInTimezone(timezone).date };
}

function call(venueId: string, path: string, body: unknown) {
  return app.request(`/v1/venues/${venueId}${path}`, {
    method: "POST",
    headers: { apikey: `write-${venueId}`, "content-type": "application/json", "Idempotency-Key": `due-${++requestCounter}` },
    body: JSON.stringify(body),
  });
}

async function book(venueId: string, date: string, table: string) {
  const res = await call(venueId, "/reservations", { date, time: "22:00", partySize: 2, tables: [table] });
  expect(res.status).toBe(200);
  return json<ReservationBody>(res);
}

const move = (venueId: string, id: string, status: string) => call(venueId, `/reservations/${id}/status`, { status });

async function unchanged(id: string, version: number) {
  const [row] = await db.select().from(reservations).where(eq(reservations.id, id));
  expect(row).toMatchObject({ status: "booked", version });
  const written = await db.select().from(events).where(and(eq(events.reservationId, id), sql`${events.type} <> 'created'`));
  expect(written).toEqual([]);
}

beforeAll(async () => {
  await migrateDb();
});

describe("a status move waits for its time", () => {
  it("refuses to seat or no-show a booking of a later day, and changes nothing", async () => {
    const { venueId, today } = await seedVenue();
    const later = await book(venueId, addDays(today, 1), "1");
    for (const status of ["seated", "no_show"]) {
      const res = await move(venueId, later.id, status);
      expect(res.status).toBe(409);
      expect((await json<{ code: string }>(res)).code).toBe("too_early");
    }
    await unchanged(later.id, later.version);
  });

  it("seats a party that comes early on its own day, but no-shows it only after its time", async () => {
    const { venueId, today } = await seedVenue();
    const early = await book(venueId, today, "1");
    const seated = await move(venueId, early.id, "seated");
    expect(seated.status).toBe(200);
    expect(await json(seated)).toMatchObject({ status: "seated" });
    const waiting = await book(venueId, today, "2");
    const noShow = await move(venueId, waiting.id, "no_show");
    expect((await json<{ code: string }>(noShow)).code).toBe("too_early");
    await unchanged(waiting.id, waiting.version);
  });

  it("lets staff correct a move back whatever the day", async () => {
    const { venueId, today } = await seedVenue();
    const early = await book(venueId, today, "1");
    expect((await move(venueId, early.id, "seated")).status).toBe(200);
    expect((await move(venueId, early.id, "booked")).status).toBe(200);
  });

  it("no-shows and seats a booking whose day and time have passed", async () => {
    const { venueId, today } = await seedVenue();
    const past = await book(venueId, addDays(today, -1), "1");
    expect((await move(venueId, past.id, "no_show")).status).toBe(200);
    const other = await book(venueId, addDays(today, -1), "2");
    expect((await move(venueId, other.id, "seated")).status).toBe(200);
  });
});
