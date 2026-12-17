import { describe, expect, it } from "vitest";
import type { LayoutChoice, LayoutSchedule } from "@/lib/api";
import { changeMoments, clockAt, dayEnd, dayTime } from "./day-stretches";

// A Friday.
const DATE = "2026-12-18";
const FRIDAY = 5;
const dinner = { openStart: "18:00", openEnd: "23:00", days: [1, 2, 3, 4, 5, 6, 7] };
const late = { openStart: "21:00", openEnd: "01:30", days: [FRIDAY] };
const schedule = (start: string | null, end: string | null, more: Partial<LayoutSchedule> = {}): LayoutSchedule => ({
  id: `s-${start}-${end}`,
  layoutId: "terrace",
  from: null,
  until: null,
  days: [1, 2, 3, 4, 5, 6, 7],
  start,
  end,
  ...more,
});
/** An instant at a clock time of a date, where the app reads it (here, the device's time zone). */
const instant = (date: string, time: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, min] = time.split(":").map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min).toISOString();
};
const choice = (startsAt: string, endsAt: string | null): LayoutChoice => ({
  id: startsAt,
  layoutId: null,
  changes: null,
  startsAt,
  endsAt,
  by: "Mara",
  date: DATE,
  allDay: false,
});
const moments = (view: { schedules?: LayoutSchedule[]; choices?: LayoutChoice[] }, services = [dinner]) =>
  changeMoments({ schedules: view.schedules ?? [], choices: view.choices ?? [] }, DATE, services);
const at = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

describe("the hours of a day", () => {
  it("opens with its first service, at noon when it has none", () => {
    expect(dayTime([late, dinner], DATE)).toBe("18:00");
    expect(dayTime([], DATE)).toBe("12:00");
  });

  it("ends at the next midnight, or where hours that run past it close", () => {
    expect(dayEnd([dinner], DATE)).toBe(24 * 60);
    expect(dayEnd([dinner, late], DATE)).toBe(24 * 60 + 90);
  });

  it("names a minute past midnight as a time of the next date", () => {
    expect(clockAt(DATE, 20 * 60)).toEqual({ date: DATE, time: "20:00" });
    expect(clockAt(DATE, 24 * 60 + 30)).toEqual({ date: "2026-12-19", time: "00:30" });
  });
});

describe("changeMoments", () => {
  it("is empty when nothing can change inside the day", () => {
    expect(moments({})).toEqual([]);
    expect(moments({ schedules: [schedule(null, null)] })).toEqual([]);
  });

  it("has the start and the end of a schedule's hours on that day, in order and once each", () => {
    expect(moments({ schedules: [schedule("21:00", "22:00"), schedule("20:00", "21:00")] })).toEqual([at("20:00"), at("21:00"), at("22:00")]);
  });

  it("leaves out a schedule that is not on that day", () => {
    const sundays = schedule("20:00", "22:00", { days: [7] });
    const ended = schedule("20:00", "22:00", { until: "2026-12-17" });
    const later = schedule("20:00", "22:00", { from: "2026-12-19" });
    expect(moments({ schedules: [sundays, ended, later] })).toEqual([]);
  });

  it("keeps only what falls after the opening and before the day ends", () => {
    expect(moments({ schedules: [schedule("12:00", "19:00"), schedule("22:00", "02:00")] })).toEqual([at("19:00"), at("22:00")]);
    expect(moments({ schedules: [schedule("22:00", "01:00")] }, [dinner, late])).toEqual([at("22:00"), 24 * 60 + 60]);
  });

  it("has where a choice begins and ends, read in the venue's time", () => {
    const evening = choice(instant(DATE, "19:30"), instant(DATE, "21:45"));
    const tomorrow = choice(instant("2026-12-19", "19:00"), null);
    expect(moments({ choices: [evening, tomorrow] })).toEqual([at("19:30"), at("21:45")]);
  });
});
