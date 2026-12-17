import { describe, expect, it } from "vitest";
import type { Table } from "@/lib/api";
import type { PlanRow } from "@/lib/seating-draft";
import { busiestTime, busyTimes, hereAt, partiesAtTable, sharingAt, stepAtOrAfter, waitingAt } from "./plan-at";

const row = (ref: string, time: string, partySize: number, tables: string[], stay = 90): PlanRow => ({
  ref,
  stored: null,
  name: ref,
  contact: "",
  note: "",
  time,
  partySize,
  stay,
  tables,
  pinned: false,
  seated: false,
  members: [],
  byHand: false,
  changed: [],
  elsewhere: null,
});
const table = (id: string): Table => ({ id, name: id, seats: 4, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0 });
const at = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

describe("who is where at a time", () => {
  const rows = [row("lee", "19:00", 4, ["T1"]), row("ruiz", "19:30", 2, ["T1"]), row("sato", "20:00", 3, []), row("kim", "19:15", 2, ["gone"])];

  it("counts a party from its arrival up to, not including, the end of its visit", () => {
    expect(hereAt(rows[0], at("19:00"))).toBe(true);
    expect(hereAt(rows[0], at("20:29"))).toBe(true);
    expect(hereAt(rows[0], at("20:30"))).toBe(false);
    expect(hereAt(rows[0], at("18:59"))).toBe(false);
  });

  it("gives the parties at one table, the first to arrive first", () => {
    expect(partiesAtTable(rows, "T1", at("19:45")).map((one) => one.ref)).toEqual(["lee", "ruiz"]);
    expect(partiesAtTable(rows, "T1", at("20:30")).map((one) => one.ref)).toEqual(["ruiz"]);
    expect(partiesAtTable(rows, "T2", at("19:45"))).toEqual([]);
  });

  it("says who waits for a table, a party at a table that is gone included", () => {
    expect(waitingAt(rows, [table("T1")], at("20:00")).map((one) => one.ref)).toEqual(["sato", "kim"]);
    expect(waitingAt(rows, [table("T1")], at("18:00"))).toEqual([]);
  });

  it("says who is at a table another party already has", () => {
    expect(sharingAt(rows, [table("T1"), table("T2")], at("19:45")).map((one) => one.ref)).toEqual(["ruiz"]);
    expect(sharingAt(rows, [table("T1")], at("19:15"))).toEqual([]);
  });
});

describe("busyTimes", () => {
  it("counts the guests at their tables at each step, and finds the busiest", () => {
    const rows = [row("lee", "19:00", 4, ["T1"], 60), row("ruiz", "19:30", 2, ["T2"], 60)];
    const times = busyTimes(rows, at("19:00"), at("21:00"), 30);
    expect(times).toEqual([
      { at: at("19:00"), guests: 4 },
      { at: at("19:30"), guests: 6 },
      { at: at("20:00"), guests: 2 },
      { at: at("20:30"), guests: 0 },
    ]);
    expect(busiestTime(times)).toBe(at("19:30"));
    expect(busiestTime([])).toBeNull();
  });
});

describe("stepAtOrAfter", () => {
  it("stops at the first step the party is there", () => {
    expect(stepAtOrAfter(at("19:10"), at("19:00"), 15)).toBe(at("19:15"));
    expect(stepAtOrAfter(at("19:15"), at("19:00"), 15)).toBe(at("19:15"));
  });
});
