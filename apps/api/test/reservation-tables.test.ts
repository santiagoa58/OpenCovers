import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import type { ReservationBody, ReservationListBody } from "./api-body";
import { json } from "./json";

const VENUE = "res-tables";
const headers = { apikey: "res-tables-key", "content-type": "application/json" };
let keyCounter = 0;

function post(path: string, body: unknown) {
  return app.request(`/v1/venues/${VENUE}${path}`, {
    method: "POST",
    headers: { ...headers, "Idempotency-Key": `k-${++keyCounter}` },
    body: JSON.stringify(body),
  });
}

/** A read of one reservation unless the caller names the list it reads. */
async function get<T = ReservationBody>(path: string) {
  const res = await app.request(`/v1/venues/${VENUE}${path}`, { headers });
  return json<T>(res);
}

async function create(extra: Record<string, unknown>) {
  const res = await post("/reservations", { date: "2026-11-12", time: "21:00", partySize: 2, ...extra });
  expect(res.status).toBe(200);
  return json<ReservationBody>(res);
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id: VENUE, timezone: "Europe/Madrid" });
  await db
    .insert(services)
    .values([{ venueId: VENUE, name: "dinner", openStart: "19:00", openEnd: "23:00" }]);
  await db.insert(tables).values(
    Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), venueId: VENUE, name: `T${i + 1}`, seats: 4 })),
  );
  await addKey(db, "res-tables-key", "res-tables-principal", [VENUE], "write");
});

describe("tables on every reservation read", () => {
  it("rejects malformed JSON, null bodies and silently ignored fields on staff writes", async () => {
    const valid = { date: "2026-11-12", time: "20:00", partySize: 2 };
    for (const [path, body] of [
      ["/reservations", null],
      ["/reservations", { ...valid, tables: "1" }],
      ["/reservations", { ...valid, guest: null }],
      ["/reservations", { ...valid, partySize: 2, unknownField: true }],
      ["/reservations/walk-in", { partySize: 2, tables: "1" }],
      ["/waitlist", { partySize: 2, guest: { name: null } }],
      ["/reservations/not-found/modify", null],
      ["/reservations/not-found/modify", { guest: {} }],
      ["/reservations/not-found/status", null],
      ["/reservations/not-found/status", { status: "unknown" }],
    ] as const) {
      const res = await post(path, body);
      expect(res.status, JSON.stringify({ path, body })).toBe(400);
      expect((await json(res)).code).toBe("invalid_request");
    }
    const malformed = await app.request(`/v1/venues/${VENUE}/reservations`, {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": "malformed-json" },
      body: "{invalid",
    });
    expect(malformed.status).toBe(400);
    expect((await json(malformed)).code).toBe("invalid_request");
  });

  it("returns explicit tables sorted ascending", async () => {
    const body = await create({ tables: ["3", "10", "2"], partySize: 8 });
    expect(body.tables).toEqual(["10", "2", "3"]);
  });

  it("returns the assigned table when the create omits tables", async () => {
    const body = await create({ date: "2026-11-13" });
    expect(body.tables).toHaveLength(1);
    expect(typeof body.tables[0]).toBe("string");
  });

  it("returns every table of a multi-table booking", async () => {
    const body = await create({ date: "2026-11-14", tables: ["5", "4"], partySize: 6 });
    expect(body.tables).toEqual(["4", "5"]);
    expect((await get(`/reservations/${body.id}`)).tables).toEqual(["4", "5"]);
  });

  it("returns the table of a walk-in", async () => {
    const res = await post("/reservations/walk-in", {
      partySize: 2,
      date: "2026-11-15",
      time: "20:00",
      tables: ["6"],
    });
    expect(res.status).toBe(200);
    expect((await json<ReservationBody>(res)).tables).toEqual(["6"]);
  });

  it("returns the new set after a modify of tables", async () => {
    const created = await create({ date: "2026-11-16", tables: ["7"] });
    const res = await post(`/reservations/${created.id}/modify`, { tables: ["9", "8"], partySize: 6 });
    expect(res.status).toBe(200);
    expect((await json<ReservationBody>(res)).tables).toEqual(["8", "9"]);
    expect((await get(`/reservations/${created.id}`)).tables).toEqual(["8", "9"]);
  });

  it("keeps the tables after attended and after no_show", async () => {
    const attended = await create({ date: "2026-11-17", tables: ["1"] });
    await post(`/reservations/${attended.id}/status`, { status: "seated" });
    const done = await post(`/reservations/${attended.id}/status`, { status: "attended" });
    expect((await json<ReservationBody>(done)).tables).toEqual(["1"]);
    expect((await get(`/reservations/${attended.id}`)).tables).toEqual(["1"]);

    const missed = await create({ date: "2026-11-17", tables: ["2"] });
    const res = await post(`/reservations/${missed.id}/status`, { status: "no_show" });
    expect((await json<ReservationBody>(res)).tables).toEqual(["2"]);
    expect((await get(`/reservations/${missed.id}`)).tables).toEqual(["2"]);
  });

  it("returns each reservation's actual allocated duration", async () => {
    const created = await create({ date: "2026-11-19", time: "20:00", tables: ["11"] });
    expect(created.durationMinutes).toBe(120);
    expect((await get(`/reservations/${created.id}`)).durationMinutes).toBe(120);
    const day = await get<ReservationListBody>("/agenda?date=2026-11-19");
    expect(day.reservations.find((r) => r.id === created.id)?.durationMinutes).toBe(120);
  });

  it("returns an empty list after cancel", async () => {
    const created = await create({ date: "2026-11-18", tables: ["3"] });
    const res = await post(`/reservations/${created.id}/cancel`, {});
    expect(res.status).toBe(200);
    expect((await json<ReservationBody>(res)).tables).toEqual([]);
    expect((await get(`/reservations/${created.id}`)).tables).toEqual([]);
  });

  it("returns tables per reservation on list, agenda and search", async () => {
    const a = await create({ date: "2026-11-20", time: "20:00", tables: ["2", "1"], partySize: 6 });
    const b = await create({ date: "2026-11-20", time: "21:00", tables: ["3"] });
    const c = await create({ date: "2026-11-20", time: "22:00", tables: ["4"] });
    await post(`/reservations/${c.id}/cancel`, {});
    const expected = new Map([
      [a.id, ["1", "2"]],
      [b.id, ["3"]],
      [c.id, []],
    ]);
    const pick = (rows: { id: string; tables: string[] }[]) =>
      new Map(rows.filter((r) => expected.has(r.id)).map((r) => [r.id, r.tables]));

    expect(pick((await get<ReservationListBody>("/agenda?date=2026-11-20")).reservations)).toEqual(expected);
    expect(pick((await get<ReservationListBody>("/reservations")).reservations)).toEqual(expected);
    expect(
      pick((await get<ReservationListBody>("/reservations/search?dateStart=2026-11-20&dateEnd=2026-11-21")).reservations),
    ).toEqual(expected);
  });
});

describe("atomic seating plan", () => {
  const change = (row: { id: string; version: number }, partySize: number, tables: string[]) =>
    ({ id: row.id, expectedVersion: row.version, partySize, tables });

  it("swaps occupied tables and increases a party atomically, keeping stored times", async () => {
    const a = await create({ date: "2026-11-23", tables: ["1"], partySize: 2 });
    const b = await create({ date: "2026-11-23", tables: ["2"], partySize: 2 });
    const res = await post("/seating-plan", { changes: [change(a, 4, ["2"]), change(b, 2, ["1"])] });
    expect(res.status).toBe(200);
    expect(await get(`/reservations/${a.id}`)).toMatchObject({
      tables: ["2"], partySize: 4, date: a.date, time: a.time, durationMinutes: a.durationMinutes, version: a.version + 1,
    });
    expect(await get(`/reservations/${b.id}`)).toMatchObject({ tables: ["1"], partySize: 2, version: b.version + 1 });
  });

  it("rolls back every edit if an unchanged reservation still occupies a destination", async () => {
    const a = await create({ date: "2026-11-24", tables: ["1"] });
    const b = await create({ date: "2026-11-24", tables: ["2"] });
    await create({ date: "2026-11-24", tables: ["3"] });
    const res = await post("/seating-plan", { changes: [change(a, 3, ["2"]), change(b, 2, ["3"])] });
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ code: "slot_taken" });
    expect(await get(`/reservations/${a.id}`)).toMatchObject({ tables: ["1"], partySize: 2, version: a.version });
    expect(await get(`/reservations/${b.id}`)).toMatchObject({ tables: ["2"], version: b.version });
  });

  it("rejects stale versions, insufficient capacity and unknown or duplicate tables", async () => {
    const a = await create({ date: "2026-11-25", tables: ["1"] });
    const b = await create({ date: "2026-11-25", tables: ["2"] });
    for (const [edits, code] of [
      [[change(a, 2, ["2"]), { ...change(b, 2, ["1"]), expectedVersion: b.version + 1 }], "reservation_changed"],
      [[change(a, 5, ["1"])], "party_size_too_large"],
      [[change(a, 2, ["unknown"])], "invalid_request"],
      [[change(a, 2, ["1", "1"])], "invalid_request"],
      [[change(a, 2, ["1"]), change(a, 3, ["2"])], "invalid_request"],
    ] as const) {
      const res = await post("/seating-plan", { changes: edits });
      expect(await json(res)).toMatchObject({ code });
      expect(await get(`/reservations/${a.id}`)).toMatchObject({ tables: ["1"], partySize: 2, version: a.version });
    }
  });

  it("accepts combined physical tables, and replays an identical request without another version change", async () => {
    const a = await create({ date: "2026-11-26", tables: ["1"] });
    const body = { changes: [change(a, 6, ["2", "3"])] };
    const send = (payload: unknown) => app.request(`/v1/venues/${VENUE}/seating-plan`, {
      method: "POST", headers: { ...headers, "Idempotency-Key": "plan-replay" }, body: JSON.stringify(payload),
    });
    expect((await send(body)).status).toBe(200);
    expect((await send(body)).status).toBe(200);
    expect((await send({ changes: [change(a, 2, ["4"])] })).status).toBe(400);
    expect(await get(`/reservations/${a.id}`)).toMatchObject({ tables: ["2", "3"], partySize: 6, version: a.version + 1 });
  });

  it("permits only one concurrent draft based on the same version", async () => {
    const a = await create({ date: "2026-11-27", tables: ["1"] });
    const results = await Promise.all([
      post("/seating-plan", { changes: [change(a, 3, ["2"])] }),
      post("/seating-plan", { changes: [change(a, 4, ["3"])] }),
    ]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await get(`/reservations/${a.id}`)).version).toBe(a.version + 1);
  });
});
