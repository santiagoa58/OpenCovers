import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { addMembership } from "../src/lib/memberships";
import { homeService } from "../src/lib/reservation-rules";
import type { ServiceRow } from "../src/lib/reservation-types";
import type { AppliedPlan, PlanAnswer, ReservationBody } from "./api-body";
import { saturdayAhead } from "./dates";

const DATE = saturdayAhead();
let count = 0;

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE events, tombstones, idempotency_keys, table_allocations, reservations, guests, grants, api_keys, services, tables, venue_memberships, session, account, verification, "user", venues RESTART IDENTITY CASCADE`,
  );
});

type Who = { cookie: string } | { apikey: string };

/** A venue open 12:00–15:00 and 19:00–23:00, with a signed-in member and a key that can both write. */
async function venue(hours = true) {
  const id = `hours-${++count}`;
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id, timezone: "Europe/Madrid" });
  if (hours) {
    await db.insert(services).values([
      { venueId: id, name: "lunch", openStart: "12:00", openEnd: "15:00" },
      { venueId: id, name: "dinner", openStart: "19:00", openEnd: "23:00" },
    ]);
  }
  await db.insert(tables).values([1, 2, 3].map((n) => ({ venueId: id, id: `t${n}`, name: `T${n}`, seats: 4 })));
  await addKey(db, `key-${id}`, "writer", [id], "write");
  const res = await auth.api.signUpEmail({ body: { name: "Owner", email: `${id}@example.com`, password: "password123" }, asResponse: true });
  const { user } = (await res.clone().json()) as { user: { id: string } };
  await addMembership(db, user.id, id, "write");
  const staff: Who = { cookie: res.headers.get("set-cookie") ?? "" };
  const key: Who = { apikey: `key-${id}` };
  const send = async <T>(who: Who, method: string, path: string, body?: unknown) => {
    const res = await app.request(`/v1/venues/${id}${path}`, {
      method,
      headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...("cookie" in who ? { Cookie: who.cookie } : who) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T & { code?: string } };
  };
  return { id, staff, key, send };
}

describe("staff book outside the opening hours (ADR-0033)", () => {
  it("takes a member's booking between the services and files it under the nearer one", async () => {
    const v = await venue();
    const made = await v.send<ReservationBody>(v.staff, "POST", "/reservations", { date: DATE, time: "17:30", partySize: 2 });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ time: "17:30", service: "dinner" });
    expect(made.body.tables).toHaveLength(1);
    const early = await v.send<ReservationBody>(v.staff, "POST", "/reservations", { date: DATE, time: "16:05", partySize: 2 });
    expect(early.body).toMatchObject({ time: "16:05", service: "lunch" });
  });

  it("still holds a key to the hours, and the explanation still says the time is outside them", async () => {
    const v = await venue();
    const made = await v.send<ReservationBody>(v.key, "POST", "/reservations", { date: DATE, time: "17:30", partySize: 2 });
    expect(made).toMatchObject({ status: 400, body: { code: "outside_hours" } });
    const why = await v.send<{ available: boolean }>(v.staff, "GET", `/availability/explain?date=${DATE}&time=17:30&partySize=2`);
    expect(why.body.available).toBe(false);
  });

  it("lets a member move a reservation out of the hours", async () => {
    const v = await venue();
    const made = await v.send<ReservationBody>(v.staff, "POST", "/reservations", { date: DATE, time: "20:00", partySize: 2 });
    const moved = await v.send<ReservationBody>(v.staff, "POST", `/reservations/${made.body.id}/modify`, { time: "16:15" });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ time: "16:15", service: "lunch" });
  });

  it("books a venue that has no opening hours at all", async () => {
    const v = await venue(false);
    const made = await v.send<ReservationBody>(v.staff, "POST", "/reservations", { date: DATE, time: "16:00", partySize: 2 });
    expect(made.status).toBe(200);
    expect(made.body.service).toBe("");
  });

  it("checks and applies a member's plan between the services, and refuses a key's", async () => {
    const v = await venue();
    const party = { clientId: "a", time: "17:00", partySize: 2, tables: ["t1"] };
    const check = await v.send<PlanAnswer>(v.staff, "POST", "/seating-plan/check", { date: DATE, parties: [party] });
    expect(check.body.problems).toEqual([]);
    const applied = await v.send<AppliedPlan>(v.staff, "POST", "/seating-plan", { date: DATE, create: [party] });
    expect(applied.status).toBe(200);
    const byKey = await v.send<AppliedPlan>(v.key, "POST", "/seating-plan", { date: DATE, create: [{ ...party, clientId: "b", tables: ["t2"] }] });
    expect(byKey).toMatchObject({ status: 400, body: { code: "outside_hours" } });
  });
});

describe("the home of a time outside the hours", () => {
  const row = (name: string, openStart: string, openEnd: string, days = [1, 2, 3, 4, 5, 6, 7]) =>
    ({ name, openStart, openEnd, days }) as ServiceRow;
  const rows = [row("lunch", "12:00", "15:00"), row("dinner", "19:00", "23:00")];

  it("is the service that serves it, else the nearer one, the later on a tie", () => {
    expect(homeService(rows, DATE, "13:00")?.name).toBe("lunch");
    expect(homeService(rows, DATE, "15:30")?.name).toBe("lunch");
    expect(homeService(rows, DATE, "18:00")?.name).toBe("dinner");
    expect(homeService(rows, DATE, "17:00")?.name).toBe("dinner");
    expect(homeService(rows, DATE, "08:00")?.name).toBe("lunch");
    expect(homeService(rows, DATE, "23:30")?.name).toBe("dinner");
  });

  it("prefers the services of that weekday, and is null without any", () => {
    expect(homeService([row("lunch", "12:00", "15:00", [1]), row("dinner", "19:00", "23:00")], DATE, "13:00")?.name).toBe("dinner");
    expect(homeService([], DATE, "13:00")).toBeNull();
  });
});
