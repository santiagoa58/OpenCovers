import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import type { LayoutsView } from "../src/lib/layouts";
import { type Explanation, getAvailability } from "../src/lib/reservations";
import { addDays, toTimestamp } from "../src/lib/time";
import type { AvailabilityBody, FloorBody, PacingBody, ReservationBody, TableAvailabilityBody } from "./api-body";
import { changes, DAY, GROUPS, layoutVenue, RAIN, ZONE } from "./layout-helpers";
import { seatedAhead } from "./clock";

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});

/** A venue with `layout` on for all of `DAY`. */
async function on(layout: typeof RAIN, when: Record<string, unknown> = { date: DAY }) {
  const v = await layoutVenue();
  await v.save({ layouts: [layout] });
  const chosen = await v.choose({ layoutId: layout.id, when });
  if (chosen.status !== 200) throw new Error(JSON.stringify(chosen.body));
  return v;
}

describe("tables outside the layout (C89)", () => {
  it("never gives a party a closed table, and does the day after", async () => {
    const v = await on(RAIN);
    expect((await v.book({})).tables).toEqual(["t1"]);
    expect((await v.book({})).tables).toEqual(["t2"]);
    expect((await v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "20:00", partySize: 2 })).body.code).toBe("no_suitable_table");
    expect((await v.book({ date: addDays(DAY, 1), partySize: 4 })).tables).toEqual(["p1"]);
  });

  it("offers no time that only a closed table could take", async () => {
    const v = await on(RAIN, { date: DAY, start: "20:00", end: "22:00" });
    const { availability } = (await v.send<AvailabilityBody>("GET", `/availability?date=${DAY}&partySize=5`)).body;
    const free = availability.dinner.filter((slot) => slot.available).map((slot) => slot.time);
    // Two hours each: up to 18:00 they are gone before the terrace closes, and from 22:00 it is open again.
    expect(free[0]).toBe("18:00");
    expect(free.slice(1).every((time: string) => time >= "22:00")).toBe(true);
    expect(free.length).toBeGreaterThan(1);
    expect((await v.send<Explanation>("GET", `/availability/explain?date=${DAY}&time=19:00&partySize=5`)).body.available).toBe(false);
  });

  it("reads the layouts once for a whole day, however many times it has", async () => {
    const v = await on(RAIN);
    const select = vi.spyOn(db, "select");
    await getAvailability(db, v.id, DAY, 2);
    const queries = select.mock.calls.length;
    select.mockRestore();
    // Two more than without a layout: the choices, and the hours that say when a day ends.
    expect(queries).toBeLessThanOrEqual(9);
  });

  it("refuses a closed table someone names, and says until when", async () => {
    const v = await on(RAIN, { date: DAY, start: "19:00", end: "22:30" });
    const refused = await v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "18:00", partySize: 2, tables: ["p1"] });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      code: "table_unavailable",
      details: { tables: [{ id: "p1", name: "P1", reason: "closed", until: toTimestamp(DAY, "22:30", ZONE).toISOString() }] },
    });
  });

  it("refuses to keep a closed table for another time or a bigger party, and nothing else", async () => {
    const v = await layoutVenue();
    const { id } = await v.book({ tables: ["p1"], partySize: 2 });
    await v.save({ layouts: [RAIN] });
    await v.choose({ layoutId: "rain", when: { date: DAY } });
    const modify = (body: unknown) => v.send("POST", `/reservations/${id}/modify`, body);
    expect((await modify({ time: "21:00" })).body.code).toBe("table_unavailable");
    expect((await modify({ partySize: 3 })).body.code).toBe("table_unavailable");
    expect((await modify({ commentary: "Birthday" })).status).toBe(200);
    expect((await modify({ partySize: 1 })).status).toBe(200);
    expect((await modify({ time: "21:00", tables: ["t1"] })).status).toBe(200);
    const other = await v.book({ date: addDays(DAY, 1), tables: ["p1"] });
    await v.choose({ layoutId: "rain", when: { date: addDays(DAY, 1) } });
    const status = (to: string) => v.send("POST", `/reservations/${other.id}/status`, { status: to });
    // Seated on its day, which is later than today.
    await seatedAhead(other.id);
    // Seated, so it stays where it is and may grow there.
    expect((await v.send("POST", `/reservations/${other.id}/modify`, { partySize: 4 })).status).toBe(200);
    expect((await status("attended")).status).toBe(200);
  });

  it("is full, not too small, for a party that only fits the normal room", async () => {
    const v = await layoutVenue({ overbookingCeiling: 8 });
    await v.save({ layouts: [RAIN] });
    const ask = async () => (await v.send<Explanation>("GET", `/availability/explain?date=${DAY}&time=20:00&partySize=8`)).body;
    const create = (partySize: number) => v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "20:00", partySize });
    await v.choose({ layoutId: "rain", when: { date: DAY } });
    expect((await create(13)).body.code).toBe("party_size_too_large");
    expect((await ask()).available).toBe(true);
    expect((await create(8)).body.tables).toEqual([]);
    expect((await ask()).reasons).toMatchObject([{ code: "no_suitable_table" }]);
    expect((await create(8)).body.code).toBe("no_suitable_table");
  });

  it("lets a guest grow online at a closed table that seats them, and gives them open tables of one area when it does not", async () => {
    const v = await layoutVenue();
    const { id } = await v.book({ tables: ["p1"], partySize: 2, guest: { name: "Bea", contact: "bea@example.com" } });
    expect((await v.send("PUT", "/online-booking", { enabled: true }, await v.staff("admin", "Ada"))).status).toBe(200);
    const { selfServiceToken } = (await v.send<{ selfServiceToken: string }>("POST", `/reservations/${id}/self-service-link`)).body;
    await v.save({ layouts: [{ ...RAIN, changes: changes({ closed: ["p1"] }) }] });
    await v.choose({ layoutId: "rain", when: { date: DAY } });
    const grow = async (partySize: number) => {
      const headers = { "content-type": "application/json", "X-Self-Service-Token": selfServiceToken };
      const { version } = await (await app.request("/v1/public/self-service", { headers })).json() as { version: number };
      const res = await app.request("/v1/public/self-service/modify", {
        method: "POST", headers: { ...headers, "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ version, partySize }),
      });
      expect([res.status, await res.text()]).toEqual([200, expect.any(String)]);
      return (await v.send<ReservationBody>("GET", `/reservations/${id}`)).body.tables;
    };
    expect(await grow(4)).toEqual(["p1"]);
    // P2 and T1 together seat six, but they are in different areas: tables are joined within one only (ADR-0033).
    await v.send("POST", "/reservations", { date: DAY, time: "21:00", partySize: 2, tables: ["t1"] });
    expect(await grow(3)).toEqual(["p1"]);
  });

  it("takes a join as one table", async () => {
    const v = await on(GROUPS);
    const five = await v.book({ partySize: 5 });
    expect(five.tables).toEqual(["t1", "t2"]);
    expect((await v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "21:00", partySize: 2, tables: ["t1", "t2"] })).body.code).toBe("slot_taken");
    const part = await v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "18:00", partySize: 2, tables: ["t1"] });
    expect(part.body).toMatchObject({ code: "table_unavailable", details: { tables: [{ name: "T1", reason: "joined", with: ["T2"] }] } });
  });

  it("does not give a join while a party from before holds one of its tables", async () => {
    const v = await layoutVenue();
    await v.book({ time: "18:00", tables: ["t1"] });
    await v.save({ layouts: [GROUPS] });
    await v.choose({ layoutId: "groups", when: { date: DAY, start: "19:00", end: "23:30" } });
    expect((await v.book({ time: "19:30", partySize: 4 })).tables).toEqual(["p1"]);
    const { tables } = (await v.send<TableAvailabilityBody>("GET", `/tables/availability?date=${DAY}&time=19:30&partySize=2`)).body;
    expect(tables.find((table) => table.id === "t2")).toEqual({ id: "t2", available: false, joined: { tables: ["t1", "t2"], seats: 5 } });
    expect(tables.find((table) => table.id === "t1")).toMatchObject({ available: false, reservedUntil: expect.any(String) });
  });

  it("puts out an extra table only while its layout is on", async () => {
    const v = await layoutVenue();
    const x1 = { id: "x1", name: "Extra", seats: 10 };
    await v.save({ layouts: [{ ...GROUPS, changes: changes({ extra: ["x1"], moved: [{ id: "t1", x: 300, y: 40, rotation: 90 }] }) }], extraTables: [x1] });
    await v.choose({ layoutId: "groups", when: { date: DAY } });
    expect((await v.book({ partySize: 10 })).tables).toEqual(["x1"]);
    const floor = async (date: string) => (await v.send<FloorBody>("GET", `/floor?date=${date}&time=20:30`)).body.tables;
    const there = await floor(DAY);
    expect(there.find((table) => table.id === "x1")).toMatchObject({ layoutOnly: true, occupied: true });
    expect(there.find((table) => table.id === "t1")).toMatchObject({ posX: 300, posY: 40, rotation: 90 });
    expect((await floor(addDays(DAY, 1))).map((table) => table.id)).toEqual(["p1", "p2", "t1", "t2"]);
    expect((await v.send<ReservationBody>("POST", "/reservations", { date: addDays(DAY, 1), time: "20:00", partySize: 2, tables: ["x1"] })).body.code).toBe("table_unavailable");
  });

  it("shows closed tables on the floor and in the picker, and counts only open seats", async () => {
    const v = await on(RAIN, { date: DAY, start: "18:00", end: "21:00" });
    const { tables: floor } = (await v.send<FloorBody>("GET", `/floor?date=${DAY}&time=19:00`)).body;
    expect(floor.filter((table) => table.closed).map((table) => table.id)).toEqual(["p1", "p2"]);
    const { tables: picker } = (await v.send<TableAvailabilityBody>("GET", `/tables/availability?date=${DAY}&time=19:00&partySize=2`)).body;
    expect(picker.find((table) => table.id === "p1")).toEqual({ id: "p1", available: false, unavailable: { reason: "closed", until: "21:00" } });
    const { pacing } = (await v.send<PacingBody>("GET", `/pacing?date=${DAY}`)).body;
    const seats = (time: string) => pacing[0].slots.find((slot) => slot.time === time)?.capacity;
    expect([seats("20:00"), seats("21:00")]).toEqual([4, 12]);
  });

  it("never leaves a new booking on a table a switch is closing", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const { version } = await v.layouts();
    const [chosen, ...bookings] = await Promise.all([
      v.send<LayoutsView>("POST", "/layouts/choices", { expectedVersion: version, layoutId: "rain", when: { date: DAY } }),
      ...["p1", "p2"].map((table) => v.send<ReservationBody>("POST", "/reservations", { date: DAY, time: "20:00", partySize: 2, tables: [table] })),
    ]);
    expect(chosen.status).toBe(200);
    const { needTable } = await v.layouts();
    // Each booking either came first and is counted as needing a table by the switch itself, or was refused.
    expect(chosen.body.needTable).toEqual(needTable);
    for (const { status, body } of bookings) expect(status === 200 || body.code === "table_unavailable").toBe(true);
  });
});
