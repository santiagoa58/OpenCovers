import { describe, expect, it } from "vitest";
import { dayBounds, dayOf, LayoutRoom, NO_CHANGES, seatsOf, type LayoutBook, type LayoutChoice, type LayoutSchedule } from "../src/lib/layout-room";

const at = (local: string) => new Date(`${local}:00+01:00`);
const DAYS = [1, 2, 3, 4, 5, 6, 7];
const table = (id: string, seats: number, zone = "", layoutOnly = false) => ({ id, name: id.toUpperCase(), seats, zone, layoutOnly });

const rain = { id: "rain", name: "Rain", changes: { ...NO_CHANGES, closed: ["p1", "p2"] } };
const winter = { id: "winter", name: "Winter", changes: { ...NO_CHANGES, closed: ["p1"] } };
const groups = { id: "groups", name: "Big groups", changes: { ...NO_CHANGES, extra: ["x1"], joins: [{ tables: ["t2", "t1"], seats: 5 }] } };

const book = (over: Partial<LayoutBook> = {}): LayoutBook => ({
  tables: [table("t1", 2), table("t2", 2), table("p1", 4, "Terrace"), table("p2", 4, "Terrace"), table("x1", 6, "", true)],
  layouts: [rain, winter, groups],
  schedules: [],
  choices: [],
  services: [{ openStart: "19:00", openEnd: "23:00", days: DAYS }],
  timezone: "Europe/Madrid",
  ...over,
});
const schedule = (layoutId: string, over: Partial<LayoutSchedule> = {}): LayoutSchedule => ({
  id: `s-${layoutId}`, layoutId, from: null, until: null, days: DAYS, start: null, end: null, ...over,
});
let made = 0;
const choice = (layoutId: string | null, startsAt: string, endsAt: string | null): LayoutChoice => ({
  id: `c${++made}`, layoutId, changes: null, startsAt: at(startsAt), endsAt: endsAt === null ? null : at(endsAt), by: "ana", madeAt: new Date(made),
});
const ids = (b: LayoutBook, from: string, to: string) => new LayoutRoom(b).unitsDuring(at(from), at(to)).map((unit) => unit.id).sort();
const on = (b: LayoutBook, when: string) => new LayoutRoom(b).at(at(when));

describe("the tables a layout offers", () => {
  it("is the normal plan, without extra tables, when nothing is set", () => {
    expect(ids(book(), "2027-01-10T20:00", "2027-01-10T22:00")).toEqual(["p1", "p2", "t1", "t2"]);
  });

  it("leaves out closed tables, puts out extra ones and takes a join as one table", () => {
    const b = book({ choices: [choice("groups", "2027-01-10T00:00", null)] });
    const units = new LayoutRoom(b).unitsDuring(at("2027-01-10T20:00"), at("2027-01-10T22:00"));
    expect(units.map((unit) => [unit.id, unit.name, unit.seats])).toEqual([["p1", "P1", 4], ["p2", "P2", 4], ["x1", "X1", 6], ["t1+t2", "T2+T1", 5]]);
    expect(seatsOf(units, ["t1", "t2"])).toBe(5);
    expect(seatsOf(units, ["t1", "t2", "p1"])).toBe(9);
    expect(seatsOf(units, ["t1"])).toBeNull();
  });

  it("gives a visit only what is there for all of it", () => {
    const b = book({ choices: [choice("rain", "2027-01-10T19:00", "2027-01-10T23:00")] });
    expect(ids(b, "2027-01-10T18:00", "2027-01-10T20:00")).toEqual(["t1", "t2"]);
    expect(ids(b, "2027-01-10T17:00", "2027-01-10T19:00")).toEqual(["p1", "p2", "t1", "t2"]);
    expect(ids(b, "2027-01-10T23:00", "2027-01-10T23:30")).toEqual(["p1", "p2", "t1", "t2"]);
  });

  it("offers neither the join nor its tables to a visit that crosses into it", () => {
    const b = book({ choices: [choice("groups", "2027-01-10T20:00", null)] });
    expect(ids(b, "2027-01-10T19:00", "2027-01-10T21:00")).toEqual(["p1", "p2"]);
  });

  it("takes the fewest seats a join has during a visit", () => {
    const wider = { id: "wider", name: "Wider", changes: { ...NO_CHANGES, joins: [{ tables: ["t1", "t2"], seats: 4 }] } };
    const b = book({ layouts: [groups, wider], choices: [choice("groups", "2027-01-10T00:00", null), choice("wider", "2027-01-10T21:00", "2027-01-10T23:00")] });
    const join = new LayoutRoom(b).unitsDuring(at("2027-01-10T20:00"), at("2027-01-10T22:00")).find((unit) => unit.id === "t1+t2");
    expect(join?.seats).toBe(4);
  });

  it("ignores what is no longer in the room", () => {
    const b = book({ tables: [table("t1", 2), table("p1", 4)], choices: [choice("groups", "2027-01-10T00:00", null)] });
    expect(ids(b, "2027-01-10T20:00", "2027-01-10T22:00")).toEqual(["p1", "t1"]);
  });

  it("says why a table cannot be had, and until when", () => {
    const closed = new LayoutRoom(book({ choices: [choice("rain", "2027-01-10T19:00", "2027-01-10T23:00")] }));
    expect(closed.whyUnavailable(["t1", "p1", "gone"], at("2027-01-10T18:00"), at("2027-01-10T20:00"))).toEqual([
      { id: "p1", reason: "closed", until: at("2027-01-10T23:00") },
    ]);
    const joined = new LayoutRoom(book({ choices: [choice("groups", "2027-01-10T00:00", null)] }));
    expect(joined.whyUnavailable(["t1"], at("2027-01-10T18:00"), at("2027-01-10T20:00"))).toEqual([{ id: "t1", reason: "joined", with: ["t2"], until: null }]);
    expect(joined.whyUnavailable(["t1", "t2"], at("2027-01-10T18:00"), at("2027-01-10T20:00"))).toEqual([]);
  });
});

describe("which layout is on", () => {
  it("goes back to the layout kept until changed when one for tonight ends", () => {
    const b = book({ choices: [choice("rain", "2027-01-10T18:00", "2027-01-11T00:00"), choice("winter", "2027-01-01T12:00", null)] });
    expect(on(b, "2027-01-10T20:00").layoutId).toBe("rain");
    expect(on(b, "2027-01-11T20:00")).toMatchObject({ layoutId: "winter", reason: "choice", endsAt: null });
  });

  it("takes a planned event over a layout kept until changed, and the newest of two with an end", () => {
    const b = book({
      choices: [
        choice("groups", "2027-01-16T00:00", "2027-01-17T00:00"),
        choice("rain", "2027-01-10T18:00", null),
        choice(null, "2027-01-16T21:00", "2027-01-16T22:00"),
      ],
    });
    expect(on(b, "2027-01-16T20:00").layoutId).toBe("groups");
    expect(on(b, "2027-01-16T21:30")).toMatchObject({ layoutId: null, reason: "choice" });
    expect(on(b, "2027-01-17T20:00").layoutId).toBe("rain");
  });

  it("takes any choice over a schedule, and the first schedule that applies", () => {
    const schedules = [schedule("groups", { days: [6] }), schedule("winter", { from: "2026-12-01", until: "2027-03-15" })];
    expect(on(book({ schedules }), "2027-01-16T20:00")).toMatchObject({ layoutId: "groups", reason: "schedule", endsAt: at("2027-01-17T00:00") });
    expect(on(book({ schedules }), "2027-01-14T20:00")).toMatchObject({ layoutId: "winter", endsAt: at("2027-03-16T00:00") });
    expect(on(book({ schedules }), "2027-03-16T20:00").reason).toBe("normal");
    expect(on(book({ schedules, choices: [choice(null, "2027-01-14T18:00", null)] }), "2027-01-14T20:00")).toMatchObject({ layoutId: null, reason: "choice" });
  });

  it("counts whole days in a row as one stretch", () => {
    const b = book({ schedules: [schedule("winter", { days: [5, 6, 7] })] });
    expect(on(b, "2027-01-15T20:00").endsAt).toEqual(at("2027-01-18T00:00"));
  });

  it("keeps hours past midnight with the date they start on", () => {
    const b = book({ schedules: [schedule("rain", { days: [6], start: "20:00", end: "02:00" })] });
    expect(on(b, "2027-01-17T01:30").layoutId).toBe("rain");
    expect(on(b, "2027-01-17T02:00").reason).toBe("normal");
    expect(on(b, "2027-01-16T01:30").reason).toBe("normal");
  });
});

describe("a day of the restaurant", () => {
  const late = [{ openStart: "19:00", openEnd: "01:00", days: [5, 6] }];

  it("lasts until its last hours close, and the next one starts there", () => {
    expect(dayBounds(late, "2027-01-15", "Europe/Madrid")).toEqual({ start: at("2027-01-15T00:00"), end: at("2027-01-16T01:00") });
    expect(dayBounds(late, "2027-01-17", "Europe/Madrid")).toEqual({ start: at("2027-01-17T01:00"), end: at("2027-01-18T00:00") });
    expect(dayOf(late, at("2027-01-17T00:30"), "Europe/Madrid")).toBe("2027-01-16");
    expect(dayOf(late, at("2027-01-17T01:00"), "Europe/Madrid")).toBe("2027-01-17");
  });

  it("is 23 hours long when the clocks go forward", () => {
    const { start, end } = dayBounds([], "2027-03-28", "Europe/Madrid");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });
});
