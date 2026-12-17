import { eq, sql } from "drizzle-orm";
import { migrateDb } from "../src/db/migrate";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { services, tableAllocations, tables, venues } from "../src/db/schema";
import {
  cancelReservation,
  createReservation,
  getAvailability,
  getFloorPlan,
  getPacing,
  getTableAvailability,
  getReservation,
  listByPrincipal,
  modifyReservation,
  setStatus,
  walkIn,
} from "../src/lib/reservations";
import { must } from "./must";

async function seedVenue(venueId: string) {
  await db.insert(venues).values({ id: venueId, timezone: "Europe/Madrid" }).onConflictDoNothing();
  await db
    .insert(services)
    .values([
      { venueId, name: "lunch", openStart: "12:00", openEnd: "16:00" },
      { venueId, name: "dinner", openStart: "19:00", openEnd: "23:00" },
    ])
    .onConflictDoNothing();
  await db
    .insert(tables)
    .values([
      { id: "1", venueId, name: "T1", seats: 2 },
      { id: "2", venueId, name: "T2", seats: 4 },
      { id: "3", venueId, name: "T3", seats: 6 },
    ])
    .onConflictDoNothing();
}

const input = {
  date: "2026-11-12",
  time: "21:00",
  durationMinutes: 120,
  partySize: 2,
  tableIds: ["1"],
};

async function seedZonedVenue(venueId: string) {
  await db.insert(venues).values({ id: venueId, timezone: "Europe/Madrid" }).onConflictDoNothing();
  await db
    .insert(services)
    .values([{ venueId, name: "dinner", openStart: "19:00", openEnd: "23:00" }])
    .onConflictDoNothing();
  await db
    .insert(tables)
    .values([
      { id: "1", venueId, name: "T1", seats: 2, zone: "Terrace" },
      { id: "2", venueId, name: "T2", seats: 4, zone: "Terrace" },
      { id: "3", venueId, name: "T3", seats: 6, zone: "Lounge" },
    ])
    .onConflictDoNothing();
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

describe("reservations", () => {
  it("creates a reservation", async () => {
    await seedVenue("create");
    const res = await createReservation(db, "create", input, "k1");
    expect(res).toEqual({ ok: true, version: 1, id: expect.any(String) });
  });

  it("rejects an overlapping table and time", async () => {
    await seedVenue("overlap");
    await createReservation(db, "overlap", input, "k1");
    const res = await createReservation(
      db,
      "overlap",
      { ...input, time: "21:30" },
      "k2",
    );
    expect(res).toEqual({ ok: false, code: "slot_taken" });
  });

  it("replays a create with the same idempotency key", async () => {
    await seedVenue("replay");
    const first = await createReservation(db, "replay", input, "k1");
    const second = await createReservation(db, "replay", input, "k1");
    expect(second).toEqual(first);
  });

  it("rejects a party larger than the tables", async () => {
    await seedVenue("capacity");
    const res = await createReservation(
      db,
      "capacity",
      { ...input, partySize: 8, tableIds: ["3"] },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "party_size_too_large" });
  });

  it("rejects a time outside service hours", async () => {
    await seedVenue("hours");
    const res = await createReservation(
      db,
      "hours",
      { ...input, time: "17:00" },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "outside_hours" });
  });

  it("modifies and bumps the version", async () => {
    await seedVenue("modify");
    const created = await createReservation(db, "modify", { ...input, tableIds: ["2"] }, "k1");
    if (!created.ok) throw new Error("create failed");
    const m1 = await modifyReservation(db, "modify", created.id, { partySize: 3 }, "k2");
    const m2 = await modifyReservation(db, "modify", created.id, { partySize: 4 }, "k3");
    expect(m1).toEqual({ ok: true, id: created.id, version: 2, guestDetailsChanged: true });
    expect(m2).toEqual({ ok: true, id: created.id, version: 3, guestDetailsChanged: true });
  });

  it("does not bump the version on a no-op modify", async () => {
    await seedVenue("modify-noop");
    const created = await createReservation(db, "modify-noop", { ...input, tableIds: ["2"] }, "k1");
    if (!created.ok) throw new Error("create failed");
    const changed = await modifyReservation(db, "modify-noop", created.id, { partySize: 3 }, "k2");
    expect(changed).toEqual({ ok: true, id: created.id, version: 2, guestDetailsChanged: true });
    const noop = await modifyReservation(db, "modify-noop", created.id, { partySize: 3 }, "k3");
    expect(noop).toEqual({ ok: true, id: created.id, version: 2, guestDetailsChanged: false });
  });

  it("lets staff correct the guest name and arrival time while preserving table occupancy", async () => {
    await seedVenue("staff-edit");
    const created = await createReservation(db, "staff-edit", input, "edit-k1");
    if (!created.ok) throw new Error("create failed");
    const changed = await modifyReservation(db, "staff-edit", created.id,
      { guestName: "Updated Name", time: "19:00" }, "edit-k2");
    expect(changed).toEqual({ ok: true, id: created.id, version: 2, guestDetailsChanged: true });
    const reservation = await getReservation(db, "staff-edit", created.id);
    expect(reservation?.guestName).toBe("Updated Name");
    expect(reservation?.time).toBe("19:00");
    expect((await getFloorPlan(db, "staff-edit", "2026-11-12", "19:00")).find(t => t.id === "1")?.occupied).toBe(true);
    const next = await createReservation(db, "staff-edit", input, "edit-k3");
    expect(next.ok).toBe(true);
  });

  it("refuses edits that exceed a table's capacity or overlap other bookings", async () => {
    await seedVenue("staff-edit-invalid");
    const created = await createReservation(db, "staff-edit-invalid", input, "edit-invalid-k1");
    if (!created.ok) throw new Error("create failed");
    expect(await modifyReservation(db, "staff-edit-invalid", created.id,
      { partySize: 3 }, "edit-invalid-k2")).toEqual({ ok: false, code: "party_size_too_large" });
    const next = await createReservation(db, "staff-edit-invalid",
      { ...input, time: "19:00", tableIds: ["1"] }, "edit-invalid-k3");
    expect(next.ok).toBe(true);
    expect(await modifyReservation(db, "staff-edit-invalid", created.id,
      { time: "19:30" }, "edit-invalid-k4")).toEqual({ ok: false, code: "slot_taken" });
  });

  it("double-books at most once under concurrency", async () => {
    await seedVenue("concurrent");
    const results = await Promise.all([
      createReservation(db, "concurrent", input, "c1"),
      createReservation(db, "concurrent", input, "c2"),
    ]);
    const ok = results.filter((r) => r.ok);
    const taken = results.filter((r) => !r.ok && r.code === "slot_taken");
    expect(ok).toHaveLength(1);
    expect(taken).toHaveLength(1);
  });

  it("transitions status and rejects invalid transitions", async () => {
    await seedVenue("status");
    const created = await createReservation(db, "status", input, "k1");
    if (!created.ok) throw new Error("create failed");
    const seated = await setStatus(db, "status", created.id, "seated", "k2", null);
    expect(seated).toEqual({ ok: true, id: created.id, version: 2 });
    const attended = await setStatus(db, "status", created.id, "attended", "k3", null);
    expect(attended).toEqual({ ok: true, id: created.id, version: 3 });
    const invalid = await setStatus(db, "status", created.id, "no_show", "k4", null);
    expect(invalid).toEqual({ ok: false, code: "invalid_transition" });
  });

  it("restores a completed reservation and reclaims its table", async () => {
    await seedVenue("status-undo");
    const created = await createReservation(db, "status-undo", input, "undo-k1");
    if (!created.ok) throw new Error("create failed");
    await setStatus(db, "status-undo", created.id, "seated", "undo-k2", null);
    await setStatus(db, "status-undo", created.id, "attended", "undo-k3", null);

    const restored = await setStatus(db, "status-undo", created.id, "booked", "undo-k4", null);
    expect(restored).toEqual({ ok: true, id: created.id, version: 4 });
    expect((await getReservation(db, "status-undo", created.id))?.status).toBe("booked");
    const allocations = await db.select().from(tableAllocations).where(eq(tableAllocations.reservationId, created.id));
    expect(allocations[0]?.active).toBe(true);
  });

  it("refuses an undo that would double-book an occupied table", async () => {
    await seedVenue("status-undo-conflict");
    const first = await createReservation(db, "status-undo-conflict", input, "conflict-k1");
    if (!first.ok) throw new Error("create failed");
    await setStatus(db, "status-undo-conflict", first.id, "seated", "conflict-k2", null);
    await setStatus(db, "status-undo-conflict", first.id, "attended", "conflict-k3", null);
    const second = await createReservation(db, "status-undo-conflict", input, "conflict-k4");
    expect(second.ok).toBe(true);

    expect(await setStatus(db, "status-undo-conflict", first.id, "booked", "conflict-k5", null))
      .toEqual({ ok: false, code: "slot_taken" });
    expect((await getReservation(db, "status-undo-conflict", first.id))?.status).toBe("attended");
  });

  it("cancels and reports already_cancelled", async () => {
    await seedVenue("cancel");
    const created = await createReservation(db, "cancel", input, "k1");
    if (!created.ok) throw new Error("create failed");
    const cancel = await cancelReservation(db, "cancel", created.id, "k2", null);
    expect(cancel.ok).toBe(true);
    const again = await cancelReservation(db, "cancel", created.id, "k3", null);
    expect(again).toEqual({ ok: false, code: "already_cancelled" });
  });

  it("reads a reservation with its service and time", async () => {
    await seedVenue("get");
    const created = await createReservation(db, "get", input, "k1");
    if (!created.ok) throw new Error("create failed");
    const res = await getReservation(db, "get", created.id);
    expect(res?.service).toBe("dinner");
    expect(res?.time).toBe("21:00");
    expect(res?.status).toBe("booked");
  });

  it("lists a principal's reservations only", async () => {
    await seedVenue("list-principal");
    await createReservation(db, "list-principal", { ...input, ownerPrincipal: "agent-a", tableIds: ["1"] }, "k1");
    await createReservation(db, "list-principal", { ...input, ownerPrincipal: "agent-a", tableIds: ["2"] }, "k2");
    await createReservation(db, "list-principal", { ...input, ownerPrincipal: "agent-b", tableIds: ["3"] }, "k3");

    const mine = await listByPrincipal(db, "list-principal", "agent-a");
    expect(mine.map((r) => r.ownerPrincipal)).toEqual(["agent-a", "agent-a"]);
    expect(mine).toHaveLength(2);
  });

  it("reports table occupancy for a floor plan", async () => {
    await seedVenue("floor");
    await createReservation(db, "floor", { ...input, tableIds: ["1"], guestName: "Ana" }, "k1");

    const exactlyOnArrival = await getFloorPlan(db, "floor", "2026-11-12", "21:00");
    expect(exactlyOnArrival.find((t) => t.id === "1")?.occupied).toBe(true);
    const during = await getFloorPlan(db, "floor", "2026-11-12", "21:30");
    expect(during.find((t) => t.id === "1")?.occupied).toBe(true);
    expect(during.find((t) => t.id === "1")?.guestName).toBe("Ana");
    expect(during.find((t) => t.id === "2")?.occupied).toBe(false);

    const after = await getFloorPlan(db, "floor", "2026-11-12", "23:00");
    expect(after.find((t) => t.id === "1")?.occupied).toBe(false);
  });

  it("tells a reserved table from a seated one, with its times and the next party", async () => {
    await seedVenue("floor-state");
    const first = await createReservation(db, "floor-state", { ...input, time: "19:00", tableIds: ["1"], guestName: "Ana" }, "k1");
    const second = await createReservation(db, "floor-state", { ...input, time: "21:00", tableIds: ["1"], guestName: "Ben" }, "k2");
    if (!first.ok || !second.ok) throw new Error("create failed");

    const before = (await getFloorPlan(db, "floor-state", "2026-11-12", "18:00")).find((t) => t.id === "1");
    expect(before).toMatchObject({ state: "free", occupied: false, next: { reservationId: first.id, guestName: "Ana", time: "19:00", partySize: 2 } });

    const reserved = (await getFloorPlan(db, "floor-state", "2026-11-12", "19:30")).find((t) => t.id === "1");
    expect(reserved).toMatchObject({ state: "reserved", occupied: true, guestName: "Ana", time: "19:00", until: "21:00", next: { guestName: "Ben", time: "21:00" } });

    expect((await setStatus(db, "floor-state", first.id, "seated", "k3", null)).ok).toBe(true);
    const seated = (await getFloorPlan(db, "floor-state", "2026-11-12", "19:30")).find((t) => t.id === "1");
    expect(seated).toMatchObject({ state: "seated", occupied: true, reservationId: first.id, until: "21:00" });
    expect(seated?.overdue).toBeUndefined();

    const free = (await getFloorPlan(db, "floor-state", "2026-11-12", "19:30")).find((t) => t.id === "2");
    expect(free).toMatchObject({ state: "free", occupied: false });
    expect(free?.next).toBeUndefined();
  });

  it("keeps a seated party on its table in the live room until the visit ends", async () => {
    await seedVenue("floor-live");
    const first = await createReservation(db, "floor-live", { ...input, time: "19:00", tableIds: ["1"], guestName: "Ana" }, "k1");
    const second = await createReservation(db, "floor-live", { ...input, time: "21:00", tableIds: ["1"], guestName: "Ben" }, "k2");
    const early = await createReservation(db, "floor-live", { ...input, time: "21:00", tableIds: ["2"], guestName: "Cleo" }, "k3");
    if (!first.ok || !second.ok || !early.ok) throw new Error("create failed");
    expect((await setStatus(db, "floor-live", first.id, "seated", "k4", null)).ok).toBe(true);
    expect((await setStatus(db, "floor-live", early.id, "seated", "k5", null)).ok).toBe(true);
    // 21:10 in Madrid (UTC+1 in November): Ana's table time ended at 21:00 and Ben's has begun.
    const now = new Date("2026-11-12T20:10:00Z");

    const live = await getFloorPlan(db, "floor-live", undefined, undefined, { now });
    expect(live.find((t) => t.id === "1")).toMatchObject({
      state: "seated", reservationId: first.id, overdue: true, until: "21:00",
      next: { reservationId: second.id, guestName: "Ben", time: "21:00" },
    });

    // A planning snapshot of the same instant shows the bookings alone.
    const snapshot = await getFloorPlan(db, "floor-live", "2026-11-12", "21:10", { now });
    expect(snapshot.find((t) => t.id === "1")).toMatchObject({ state: "reserved", reservationId: second.id });

    // Seated before the booked time: the live room shows the party, the snapshot shows a free table.
    const earlier = new Date("2026-11-12T19:40:00Z");
    expect((await getFloorPlan(db, "floor-live", undefined, undefined, { now: earlier })).find((t) => t.id === "2"))
      .toMatchObject({ state: "seated", reservationId: early.id, time: "21:00" });
    expect((await getFloorPlan(db, "floor-live", "2026-11-12", "20:40", { now: earlier })).find((t) => t.id === "2"))
      .toMatchObject({ state: "free", next: { reservationId: early.id } });

    // Ending the visit frees the table for the party that is waiting.
    expect((await setStatus(db, "floor-live", first.id, "attended", "k6", null)).ok).toBe(true);
    expect((await getFloorPlan(db, "floor-live", undefined, undefined, { now })).find((t) => t.id === "1"))
      .toMatchObject({ state: "reserved", reservationId: second.id });
  });

  it("marks a table unavailable when its reservation overlaps any part of the proposed seating", async () => {
    await seedVenue("table-availability");
    const booked = await createReservation(db, "table-availability",
      { ...input, time: "21:00" }, "table-availability-k1");
    expect(booked.ok).toBe(true);
    const atArrival = await getTableAvailability(db, "table-availability", "2026-11-12", "21:00", 2);
    expect(atArrival.find((t) => t.id === "1")?.available).toBe(false);
    const beforeBusyWindow = await getTableAvailability(db, "table-availability", "2026-11-12", "20:30", 2);
    expect(beforeBusyWindow.find((t) => t.id === "1")?.available).toBe(false);
    expect(beforeBusyWindow.find((t) => t.id === "2")?.available).toBe(true);
    const after = await getTableAvailability(db, "table-availability", "2026-11-12", "23:00", 2);
    expect(after.find((t) => t.id === "1")?.available).toBe(true);
  });

  it("reports pacing (covers vs capacity) per slot", async () => {
    await seedVenue("pacing");
    await createReservation(db, "pacing", { ...input, partySize: 2 }, "k1");

    const pacing = await getPacing(db, "pacing", "2026-11-12");
    const dinner = must(pacing.find((p) => p.service === "dinner"), "the dinner pacing");
    expect(dinner).toBeDefined();
    expect(dinner.slots.find((s) => s.time === "19:00")?.covers).toBe(0);
    expect(dinner.slots.find((s) => s.time === "21:00")?.covers).toBe(2);
    expect(dinner.slots.find((s) => s.time === "21:00")?.capacity).toBe(12);
  });

  it("handles a service that crosses midnight", async () => {
    await db.insert(venues).values({ id: "midnight", timezone: "UTC" }).onConflictDoNothing();
    await db.insert(services).values([{ venueId: "midnight", name: "dinner", openStart: "18:00", openEnd: "01:00" }]).onConflictDoNothing();
    await db.insert(tables).values([{ id: "1", venueId: "midnight", name: "T1", seats: 2 }]).onConflictDoNothing();

    const pacing = await getPacing(db, "midnight", "2026-11-12");
    const dinner = must(pacing.find((p) => p.service === "dinner"), "the dinner pacing");
    expect(dinner).toBeDefined();
    expect(dinner.slots.length).toBeGreaterThan(0);
    expect(dinner.slots[0].time).toBe("18:00");

    const availability = await getAvailability(db, "midnight", "2026-11-12", 2);
    expect(availability.dinner).toBeDefined();
    expect(availability.dinner.length).toBeGreaterThan(0);
  });
});

async function allocatedTableIds(reservationId: string): Promise<string[]> {
  const rows = await db
    .select()
    .from(tableAllocations)
    .where(eq(tableAllocations.reservationId, reservationId));
  return rows.map((r) => r.tableId).sort();
}

describe("auto-assign tables", () => {
  it("picks the smallest free table that fits the party", async () => {
    await seedVenue("auto-small");
    const res = await createReservation(
      db,
      "auto-small",
      { ...input, tableIds: undefined },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["1"]);
  });

  it("picks a single larger table when the party exceeds the small ones", async () => {
    await seedVenue("auto-single");
    const res = await createReservation(
      db,
      "auto-single",
      { ...input, partySize: 5, tableIds: undefined },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["3"]);
  });

  it("combines tables when no single table fits", async () => {
    await seedVenue("auto-combo");
    const res = await createReservation(
      db,
      "auto-combo",
      { ...input, partySize: 7, tableIds: undefined },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["1", "3"]);
  });

  it("skips occupied tables", async () => {
    await seedVenue("auto-skip");
    await createReservation(db, "auto-skip", { ...input, tableIds: ["1"] }, "busy");
    const res = await createReservation(
      db,
      "auto-skip",
      { ...input, tableIds: undefined },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["2"]);
  });

  it("returns no_suitable_table when every table is taken", async () => {
    await seedVenue("auto-full");
    await createReservation(db, "auto-full", { ...input, tableIds: ["1"] }, "b1");
    await createReservation(db, "auto-full", { ...input, tableIds: ["2"] }, "b2");
    await createReservation(db, "auto-full", { ...input, tableIds: ["3"] }, "b3");
    const res = await createReservation(
      db,
      "auto-full",
      { ...input, tableIds: undefined },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "no_suitable_table" });
  });

  it("returns party_size_too_large when the party exceeds the venue capacity", async () => {
    await seedVenue("auto-capacity");
    const res = await createReservation(
      db,
      "auto-capacity",
      { ...input, partySize: 13, tableIds: undefined },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "party_size_too_large" });
  });
});

describe("zones", () => {
  it("auto-assigns within the requested zone", async () => {
    await seedZonedVenue("zone-auto");
    const res = await createReservation(
      db,
      "zone-auto",
      { ...input, partySize: 4, tableIds: undefined, zone: "Terrace" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["2"]);
  });

  it("combines tables within the zone", async () => {
    await seedZonedVenue("zone-combo");
    const res = await createReservation(
      db,
      "zone-combo",
      { ...input, partySize: 6, tableIds: undefined, zone: "Terrace" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    expect(await allocatedTableIds(res.id)).toEqual(["1", "2"]);
  });

  it("rejects explicit tables outside the requested zone", async () => {
    await seedZonedVenue("zone-mismatch");
    const res = await createReservation(
      db,
      "zone-mismatch",
      { ...input, tableIds: ["3"], zone: "Terrace" },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "invalid_request" });
  });

  it("stores and returns the zone", async () => {
    await seedZonedVenue("zone-store");
    const res = await createReservation(
      db,
      "zone-store",
      { ...input, tableIds: ["1"], zone: "Terrace" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    const r = await getReservation(db, "zone-store", res.id);
    expect(r?.zone).toBe("Terrace");
  });
});

describe("walk-in", () => {
  it("seats a guest immediately with explicit tables", async () => {
    await seedVenue("walkin-explicit");
    const res = await walkIn(
      db,
      "walkin-explicit",
      { date: "2026-11-12", time: "21:00", partySize: 2, tableIds: ["1"] },
      "k1",
    );
    if (!res.ok) throw new Error("walk-in failed");
    const r = await getReservation(db, "walkin-explicit", res.id);
    expect(r?.status).toBe("seated");
    expect(await allocatedTableIds(res.id)).toEqual(["1"]);
  });

  it("auto-assigns tables when none are provided", async () => {
    await seedVenue("walkin-auto");
    const res = await walkIn(
      db,
      "walkin-auto",
      { date: "2026-11-12", time: "21:00", partySize: 4 },
      "k1",
    );
    if (!res.ok) throw new Error("walk-in failed");
    const r = await getReservation(db, "walkin-auto", res.id);
    expect(r?.status).toBe("seated");
    expect(await allocatedTableIds(res.id)).toEqual(["2"]);
  });
});

describe("booking rules", () => {
  it("rejects a time off the slot grid", async () => {
    await seedVenue("rules-grid");
    const res = await createReservation(
      db,
      "rules-grid",
      { ...input, time: "19:10" },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "outside_hours" });
  });

  it("rejects a time after the last seating", async () => {
    await seedVenue("rules-seating");
    await db
      .update(venues)
      .set({ lastSeatingOffsetMinutes: 30 })
      .where(eq(venues.id, "rules-seating"));
    const res = await createReservation(
      db,
      "rules-seating",
      { ...input, time: "22:45" },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "outside_hours" });
  });

  it("rejects a booking within the lead time", async () => {
    await seedVenue("rules-lead");
    await db
      .update(venues)
      .set({ leadTimeMinutes: 30 })
      .where(eq(venues.id, "rules-lead"));
    const res = await createReservation(
      db,
      "rules-lead",
      { ...input, date: "2020-01-01" },
      "k1",
    );
    expect(res).toEqual({ ok: false, code: "lead_time_violation" });
  });

  it("lets a walk-in bypass the slot grid", async () => {
    await seedVenue("rules-walkin");
    const res = await walkIn(
      db,
      "rules-walkin",
      { date: "2026-11-12", time: "19:10", partySize: 2, tableIds: ["1"] },
      "k1",
    );
    expect(res.ok).toBe(true);
  });
});
