import { describe, expect, it } from "vitest";
import type { LayoutSchedule } from "@/lib/api";
import { extrasInUse, NO_CHANGES, schedulesMeet, tablesIn } from "./layouts";

const schedule = (over: Partial<LayoutSchedule>): LayoutSchedule => ({
  id: "s", layoutId: "l", from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], start: null, end: null, ...over,
});
const table = (id: string) => ({ id, name: id.toUpperCase(), seats: 2, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0 });

describe("schedules that meet", () => {
  it("looks at dates, weekdays and hours", () => {
    const winter = schedule({ from: "2026-12-01", until: "2027-03-15" });
    expect(schedulesMeet(winter, schedule({ from: "2027-03-15" }))).toBe(true);
    expect(schedulesMeet(winter, schedule({ from: "2027-03-16" }))).toBe(false);
    expect(schedulesMeet(schedule({ days: [1, 2] }), schedule({ days: [3] }))).toBe(false);
    expect(schedulesMeet(schedule({ start: "12:00", end: "16:00" }), schedule({ start: "16:00", end: "23:00" }))).toBe(false);
  });

  it("follows hours past midnight into the next day, and from Sunday into Monday", () => {
    const late = schedule({ days: [7], start: "20:00", end: "02:00" });
    expect(schedulesMeet(late, schedule({ days: [1], start: "01:00", end: "03:00" }))).toBe(true);
    expect(schedulesMeet(late, schedule({ days: [1], start: "02:00", end: "03:00" }))).toBe(false);
  });
});

describe("a layout's tables", () => {
  it("are the normal ones with its changes, and only its own extra ones", () => {
    const changes = { closed: ["t1"], extra: ["x1"], joins: [{ tables: ["t2", "x1"], seats: 5 }], moved: [{ id: "t2", x: 40, y: 8, rotation: 90 }] };
    const shown = tablesIn(changes, [table("t1"), table("t2"), { ...table("x2"), layoutOnly: true }], [table("x1"), table("x2")]);
    expect(shown.map(({ id }) => id)).toEqual(["t1", "t2", "x1"]);
    expect(shown[0]).toMatchObject({ closed: true });
    expect(shown[1]).toMatchObject({ posX: 40, posY: 8, rotation: 90, joined: { seats: 5 } });
  });

  it("keeps an extra table that a layout or changes for a time still put out", () => {
    const view = {
      layouts: [{ id: "a", name: "A", changes: { ...NO_CHANGES, extra: ["x1"] } }],
      choices: [{ id: "c", layoutId: null, changes: { ...NO_CHANGES, extra: ["x2"] }, startsAt: "", endsAt: null, by: "", date: "2026-12-16", allDay: false }],
    };
    expect(extrasInUse(view, [table("x1"), table("x2"), table("x3")]).map(({ id }) => id)).toEqual(["x1", "x2"]);
  });
});
