import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services } from "../src/db/schema";
import { chooseLayout, dropChoice, type LayoutsView, layoutsView, saveLayouts } from "../src/lib/layouts";
import { addDays, isoWeekday, toTimestamp } from "../src/lib/time";
import { changes, DAY, GROUPS, layoutVenue, RAIN, TODAY, ZONE } from "./layout-helpers";
import { must } from "./must";

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});

const X1 = { id: "x1", name: "Extra 1", seats: 6, zone: "", shape: "round", posX: 10, posY: 20, rotation: 0 };

describe("keeping layouts (C87)", () => {
  it("answers the normal plan while a venue has none", async () => {
    const v = await layoutVenue();
    expect(await v.layouts()).toEqual({
      version: 0, layouts: [], schedules: [], extraTables: [], choices: [], needTable: [], undo: null,
      on: { layoutId: null, changes: changes(), changed: false, reason: "normal", choiceId: null, scheduleId: null, until: null, lastDate: null, by: null, otherwise: null },
    });
  });

  it("is for Admin and Can edit, signed in: View only reads, and a key changes nothing", async () => {
    const v = await layoutVenue();
    const reader = await v.staff("read", "Rui");
    const body = { expectedVersion: 0, layouts: [RAIN], schedules: [], extraTables: [] };
    for (const who of [reader, v.key]) {
      expect((await v.send("GET", "/layouts", undefined, who)).status).toBe(200);
      expect((await v.send("PUT", "/layouts", body, who)).body.code).toBe("forbidden");
      expect((await v.send("POST", "/layouts/choices", { expectedVersion: 0, layoutId: null, when: { now: true, until: null } }, who)).body.code).toBe("forbidden");
      expect((await v.send<LayoutsView>("POST", "/layouts/undo", { expectedVersion: 0 }, who)).body.code).toBe("forbidden");
    }
    expect((await v.send("PUT", "/layouts", body, await v.staff("admin", "Ada"))).status).toBe(200);
  });

  it("refuses a change of layouts that someone else changed, and says who", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const late = await v.send("PUT", "/layouts", { expectedVersion: 0, layouts: [], schedules: [], extraTables: [] });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: "layouts_changed", details: { by: "Ana" } });
    expect((await v.layouts()).layouts).toEqual([RAIN]);
  });

  it("refuses layouts that make no sense", async () => {
    const v = await layoutVenue();
    const bad = [
      changes({ joins: [{ tables: ["t1"], seats: 2 }] }),
      changes({ joins: [{ tables: ["t1", "t2"], seats: 4 }, { tables: ["t2", "p1"], seats: 4 }] }),
      changes({ closed: ["t1"], joins: [{ tables: ["t1", "t2"], seats: 4 }] }),
      changes({ joins: [{ tables: ["t1", "x1"], seats: 8 }] }),
    ];
    for (const each of bad) {
      expect((await v.save({ layouts: [{ ...RAIN, changes: each }], extraTables: [X1] })).body.code).toBe("invalid_request");
    }
    expect((await v.save({ layouts: [RAIN, { ...GROUPS, name: "rain" }] })).body.code).toBe("invalid_request");
    expect((await v.save({ layouts: [], schedules: [{ id: "s", layoutId: "rain", from: null, until: null, days: [1], start: null, end: null }] })).body.code).toBe("invalid_request");
    expect((await v.layouts()).version).toBe(0);
  });

  it("keeps extra tables out of the normal plan, and out of reach of its routes", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [{ ...GROUPS, changes: changes({ extra: ["x1"] }) }], extraTables: [X1] });
    const { tables } = (await v.send<{ tables: { id: string; layoutOnly?: true }[] }>("GET", "/tables")).body;
    expect(tables.filter((table) => table.layoutOnly).map((table) => table.id)).toEqual(["x1"]);
    const admin = await v.staff("admin", "Ada");
    expect((await v.send("POST", "/tables", { id: "x1", name: "Mine", seats: 1 }, admin)).body.code).toBe("invalid_request");
    await v.send("DELETE", "/tables/x1", undefined, admin);
    expect((await v.layouts()).extraTables).toEqual([X1]);
  });

  it("keeps an extra table while a party holds it, and lets it go with the next change after", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [{ ...GROUPS, changes: changes({ extra: ["x1"] }) }], extraTables: [X1] });
    await v.choose({ layoutId: "groups", when: { date: DAY } });
    const { id } = await v.book({ partySize: 6, tables: ["x1"] });
    const gone = await v.save({ layouts: [RAIN] });
    expect(gone.body).toMatchObject({ layouts: [RAIN], extraTables: [X1], needTable: [{ date: DAY, parties: [{ id }] }] });
    expect((await v.send("POST", `/reservations/${id}/cancel`)).status).toBe(200);
    expect((await v.save({ layouts: [RAIN] })).body.extraTables).toEqual([]);
  });

  it("takes the days of a schedule for one date as all of them", async () => {
    const v = await layoutVenue();
    const date = { id: "s1", layoutId: "rain", from: DAY, until: DAY, days: [(isoWeekday(DAY) % 7) + 1], start: null, end: null };
    await v.save({ layouts: [RAIN], schedules: [date] });
    expect((await v.send<LayoutsView>("GET", `/layouts?date=${DAY}&time=20:00`)).body.on).toMatchObject({ layoutId: "rain", scheduleId: "s1", lastDate: DAY });
  });

  it("forgets a table that leaves the normal plan", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    await v.send("DELETE", "/tables/p2", undefined, await v.staff("admin", "Ada"));
    expect((await v.layouts()).layouts[0].changes.closed).toEqual(["p1"]);
    // Saved again by someone who still had it on the screen.
    expect((await v.save({ layouts: [RAIN] })).body.layouts[0].changes.closed).toEqual(["p1"]);
  });
});

describe("putting a layout on (C88)", () => {
  it("says which is on, until when and by whom", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const { body } = await v.choose({ layoutId: "rain", when: { now: true, until: null } });
    expect(body.on).toMatchObject({ layoutId: "rain", reason: "choice", until: null, by: "Ana", changed: false, changes: RAIN.changes });
    expect(body.undo).toEqual({ by: "Ana" });
  });

  it("lasts the rest of today until the last hours close, also after midnight", async () => {
    const v = await layoutVenue();
    await db.update(services).set({ openEnd: "01:00" }).where(eq(services.venueId, v.id));
    await saveLayouts(db, v.id, { expectedVersion: 0, dryRun: false, layouts: [RAIN], schedules: [], extraTables: [] }, "ana");
    const lateNight = toTimestamp(DAY, "00:30", ZONE);
    const result = await chooseLayout(
      db, v.id, { expectedVersion: 1, dryRun: false, layoutId: "rain", extraTables: [], when: { now: true, until: "today" } }, "ana", lateNight,
    );
    expect(result.ok && result.view.on.until).toBe(toTimestamp(DAY, "01:00", ZONE).toISOString());
  });

  it("takes a time that has passed today as tomorrow's", async () => {
    const v = await layoutVenue();
    const evening = toTimestamp(DAY, "22:00", ZONE);
    const until = (time: string) =>
      chooseLayout(db, v.id, { expectedVersion: 0, dryRun: true, layoutId: null, extraTables: [], when: { now: true, until: time } }, "ana", evening);
    const [later, next] = [await until("23:15"), await until("02:00")];
    expect(later.ok && later.view.on.until).toBe(toTimestamp(DAY, "23:15", ZONE).toISOString());
    expect(next.ok && next.view.on.until).toBe(toTimestamp(addDays(DAY, 1), "02:00", ZONE).toISOString());
  });

  it("gives way again to the layout kept until changed, and leaves a planned one alone", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN, GROUPS] });
    await v.choose({ layoutId: "groups", when: { now: true, until: null } });
    await v.choose({ layoutId: null, when: { date: DAY, start: "19:00", end: "21:00" } });
    const { body } = await v.choose({ layoutId: "rain", when: { now: true, until: "today" } });
    expect(body.on).toMatchObject({ layoutId: "rain", otherwise: { layoutId: "groups", changed: false } });
    const asked = (await v.send<LayoutsView>("GET", `/layouts?date=${DAY}&time=20:00`)).body.on;
    expect(asked).toMatchObject({ layoutId: null, reason: "choice", otherwise: { layoutId: "groups" } });
    expect((await v.send<LayoutsView>("GET", `/layouts?date=${DAY}`)).body.code).toBe("invalid_request");
    const at = async (date: string, time: string) =>
      must((await db.transaction((tx) => layoutsView(tx, v.id, toTimestamp(date, time, ZONE))))).on;
    expect(await at(addDays(TODAY, 2), "20:00")).toMatchObject({ layoutId: "groups", reason: "choice" });
    expect(await at(DAY, "20:00")).toMatchObject({ layoutId: null, reason: "choice" });
    expect(await at(DAY, "21:00")).toMatchObject({ layoutId: "groups" });
  });

  it("is off for the whole minute in which it is ended, and the last of two choices in one minute is on", async () => {
    const v = await layoutVenue();
    await saveLayouts(db, v.id, { expectedVersion: 0, dryRun: false, layouts: [RAIN, GROUPS], schedules: [], extraTables: [] }, "ana");
    const at = (seconds: number) => new Date(toTimestamp(DAY, "20:00", ZONE).getTime() + seconds * 1000);
    const pick = (expectedVersion: number, layoutId: string, now: Date) =>
      chooseLayout(db, v.id, { expectedVersion, dryRun: false, layoutId, extraTables: [], when: { now: true, until: null } }, "ana", now);
    const on = async (time: string) => (await v.send<LayoutsView>("GET", `/layouts?date=${DAY}&time=${time}`)).body.on.layoutId;

    await pick(1, "groups", at(5));
    const rain = await pick(2, "rain", at(20));
    expect(await on("20:00")).toBe("rain");
    const [choice] = rain.ok ? rain.view.choices : [];
    await dropChoice(db, v.id, choice.id, { expectedVersion: 3, dryRun: false }, "ana", at(100));
    expect([await on("20:00"), await on("20:01")]).toEqual(["rain", null]);
  });

  it("ends what is on now when another is chosen now, and undo brings it back once", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN, GROUPS] });
    const first = (await v.choose({ layoutId: "rain", when: { now: true, until: "today" } })).body;
    const second = (await v.choose({ layoutId: "groups", when: { now: true, until: "today" } })).body;
    expect(second.choices).toHaveLength(1);
    const back = await v.send<LayoutsView>("POST", "/layouts/undo", { expectedVersion: second.version });
    expect(back.body.choices).toEqual(first.choices);
    expect(back.body.on.layoutId).toBe("rain");
    expect(back.body.undo).toBeNull();
    expect((await v.send<LayoutsView>("POST", "/layouts/undo", { expectedVersion: back.body.version })).body.code).toBe("invalid_request");
  });

  it("undoes a deleted layout with its schedule, its choice and its extra table", async () => {
    const v = await layoutVenue();
    const party = { ...GROUPS, changes: changes({ extra: ["x1"] }) };
    const schedules = [{ id: "s1", layoutId: "groups", from: null, until: null, days: [6, 7], start: "18:00", end: "23:00" }];
    await v.save({ layouts: [party], schedules, extraTables: [X1] });
    const before = (await v.choose({ layoutId: "groups", when: { now: true, until: null } })).body;
    const gone = (await v.save({ layouts: [] })).body;
    expect(gone).toMatchObject({ layouts: [], choices: [], extraTables: [], on: { reason: "normal" } });
    const back = (await v.send<LayoutsView>("POST", "/layouts/undo", { expectedVersion: gone.version })).body;
    for (const field of ["layouts", "schedules", "extraTables", "choices", "on"] as const) expect(back[field]).toEqual(before[field]);
  });

  it("takes the place of earlier plans within its hours, and leaves a wider one", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN, GROUPS] });
    await v.choose({ layoutId: "rain", when: { date: DAY, start: "18:00", end: "20:00" } });
    const whole = (await v.choose({ layoutId: "groups", when: { date: DAY } })).body;
    expect(whole.choices).toMatchObject([{ layoutId: "groups", date: DAY, allDay: true }]);
    const both = (await v.choose({ layoutId: "rain", when: { date: DAY, start: "18:00", end: "20:00" } })).body;
    expect(both.choices).toMatchObject([{ layoutId: "groups" }, { layoutId: "rain", date: DAY, allDay: false }]);
  });

  it("goes back to what comes next when a choice is taken away", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const on = (await v.choose({ layoutId: "rain", when: { now: true, until: null } })).body;
    const off = (await v.send<LayoutsView>("DELETE", `/layouts/choices/${on.on.choiceId}`, { expectedVersion: on.version })).body;
    expect(off).toMatchObject({ choices: [], on: { reason: "normal" } });
  });

  it("keeps changes made just for now apart from the layout they started from", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const own = changes({ closed: ["p1"], extra: ["x1"] });
    const now = (await v.choose({ layoutId: "rain", changes: own, extraTables: [X1], when: { now: true, until: "today" } })).body;
    expect(now.on).toMatchObject({ layoutId: "rain", changed: true, changes: own });
    const after = (await v.save({ layouts: [], extraTables: [X1] })).body;
    expect(after.on).toMatchObject({ layoutId: null, changed: true, changes: own });
  });

  it("refuses a day that is over and a layout there is not", async () => {
    const v = await layoutVenue();
    expect((await v.choose({ layoutId: null, when: { date: addDays(TODAY, -2) } })).body.code).toBe("invalid_request");
    expect((await v.choose({ layoutId: "rain", when: { date: DAY } })).body.code).toBe("invalid_request");
  });
});

describe("who would need another table (C88)", () => {
  it("counts them by date on a dry run, and writes nothing", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    const out = await v.book({ tables: ["p1"], guest: { name: "Bea" } });
    await v.book({ tables: ["t1"] });
    const later = await v.book({ date: addDays(DAY, 1), tables: ["p2"], time: "21:00" });
    const seated = await v.book({ tables: ["p2"], time: "21:00" });
    await v.send("POST", `/reservations/${seated.id}/status`, { status: "seated" });

    const dry = await v.choose({ dryRun: true, layoutId: "rain", when: { now: true, until: null } });
    expect(dry.body.needTable).toEqual([
      { date: DAY, parties: [{ id: out.id, time: "20:00", guestName: "Bea", partySize: 2, tables: ["p1"] }] },
      { date: addDays(DAY, 1), parties: [{ id: later.id, time: "21:00", guestName: "", partySize: 2, tables: ["p2"] }] },
    ]);
    expect(await v.layouts()).toMatchObject({ version: dry.body.version, choices: [], needTable: [] });
  });

  it("counts a party at part of a join, and one its join has too few seats for", async () => {
    const v = await layoutVenue();
    await v.book({ tables: ["t1"] });
    await v.book({ tables: ["p1", "p2"], partySize: 8 });
    const tight = { ...GROUPS, changes: changes({ joins: [{ tables: ["t1", "t2"], seats: 4 }, { tables: ["p1", "p2"], seats: 6 }] }) };
    await v.save({ layouts: [tight] });
    const { body } = await v.choose({ layoutId: "groups", when: { date: DAY } });
    expect(body.needTable[0].parties.map((party: { tables: string[] }) => party.tables)).toEqual(expect.arrayContaining([["t1"], ["p1", "p2"]]));
  });
});
