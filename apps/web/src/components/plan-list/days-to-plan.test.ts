import { describe, expect, it } from "vitest";
import type { Reservation } from "@/lib/api";
import { EMPTY_PLAN } from "@/lib/seating-draft";
import { daysToPlan, unsavedChanges } from "./days-to-plan";

const reservation = (id: string, date: string, partySize: number, tables: string[], status = "booked"): Reservation => ({
  id,
  venueId: "v1",
  date,
  time: "20:00",
  service: "Dinner",
  partySize,
  status,
  version: 1,
  bookedVia: "staff",
  guest: { name: id },
  tables,
});

describe("daysToPlan", () => {
  it("counts the reservations, the guests and the parties without a table of each day, soonest first", () => {
    const days = daysToPlan(
      [
        reservation("b", "2026-12-19", 2, []),
        reservation("a", "2026-12-18", 4, ["T1"]),
        reservation("c", "2026-12-18", 3, []),
        reservation("d", "2026-12-18", 5, [], "seated"),
      ],
      new Map(),
      "2026-12-17",
    );
    expect(days).toEqual([
      { date: "2026-12-18", reservations: 3, guests: 12, withoutTable: 2, unsaved: 0 },
      { date: "2026-12-19", reservations: 1, guests: 2, withoutTable: 1, unsaved: 0 },
    ]);
  });

  it("leaves out the cancelled and the no-shows, and the days gone by", () => {
    const days = daysToPlan(
      [reservation("a", "2026-12-18", 2, [], "cancelled"), reservation("b", "2026-12-18", 2, [], "no_show"), reservation("c", "2026-12-16", 2, [])],
      new Map(),
      "2026-12-17",
    );
    expect(days).toEqual([]);
  });

  it("lists a day with changes kept on this device even when nothing is booked, and says how many", () => {
    const days = daysToPlan([reservation("a", "2026-12-18", 2, ["T1"])], new Map([["2026-12-18", 2], ["2026-12-20", 1], ["2026-12-10", 4], ["2026-12-21", 0]]), "2026-12-17");
    expect(days).toEqual([
      { date: "2026-12-18", reservations: 1, guests: 2, withoutTable: 0, unsaved: 2 },
      { date: "2026-12-20", reservations: 0, guests: 0, withoutTable: 0, unsaved: 1 },
    ]);
  });
});

describe("unsavedChanges", () => {
  it("counts a plan that was sent and never answered as at least one", () => {
    expect(unsavedChanges({ plan: EMPTY_PLAN, sent: null })).toBe(0);
    expect(unsavedChanges({ plan: EMPTY_PLAN, sent: { key: "k" } })).toBe(1);
  });
  it("counts the parties the plan changes or adds", () => {
    const plan = { edits: { a: { version: 1, tables: ["T1"] } }, added: [] };
    expect(unsavedChanges({ plan, sent: null })).toBe(1);
  });
});
