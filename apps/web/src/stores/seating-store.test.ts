import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_PLAN, type Plan } from "@/lib/seating-draft";
import { claimPlans, NO_ENTRY, planKey, useSeatingStore } from "./seating-store";

const store = () => useSeatingStore.getState();
const TODAY = "2026-12-16";
const KEY = planKey("v1", "2099-01-02");
const SAVED = `opencovers-seating:${KEY}`;
const step = (id: string): Plan => ({
  edits: { [id]: { version: 1, tables: ["t2"] } },
  added: [],
});

describe("unfinished seating plans on the device", () => {
  beforeEach(() => {
    localStorage.clear();
    store().forget();
  });
  afterEach(() => vi.restoreAllMocks());

  it("is saved on every edit and read back, without the undo steps", () => {
    store().edit(KEY, () => step("a"));
    store().setSeatFirst(KEY, "most_parties");
    expect(localStorage.getItem(SAVED)).toContain('"a"');
    store().reread(KEY);
    expect(store().entries[KEY]).toMatchObject({
      plan: step("a"),
      seatFirst: "most_parties",
      past: [],
    });
  });

  it("undoes and redoes step by step, and a new edit ends the redo", () => {
    store().edit(KEY, () => step("a"));
    store().edit(KEY, () => step("b"));
    store().undo(KEY);
    expect(store().entries[KEY]?.plan).toEqual(step("a"));
    store().redo(KEY);
    expect(store().entries[KEY]?.plan).toEqual(step("b"));
    store().undo(KEY);
    store().undo(KEY);
    expect(store().entries[KEY]?.plan).toEqual(EMPTY_PLAN);
    expect(localStorage.getItem(SAVED)).toBeNull();
    store().edit(KEY, () => step("c"));
    expect(store().entries[KEY]?.future).toEqual([]);
  });

  it("an edit that changes nothing is not a step", () => {
    store().edit(KEY, () => step("a"));
    store().edit(KEY, () => step("a"));
    expect(store().entries[KEY]?.past).toHaveLength(1);
  });

  it("drops a plan when it is discarded, when its day has passed and after a week", () => {
    store().edit(KEY, () => step("a"));
    store().discard(KEY);
    expect(localStorage.getItem(SAVED)).toBeNull();
    store().edit(planKey("v1", "2020-01-01"), () => step("a"));
    store().edit(KEY, () => step("a"));
    store().sweep("v1", TODAY);
    expect(Object.keys(store().entries)).toEqual([KEY]);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 8 * 24 * 3600 * 1000);
    store().sweep("v1", TODAY);
    expect(store().entries).toEqual({});
    expect(localStorage.getItem(SAVED)).toBeNull();
  });

  it("leaves the days of another restaurant alone: there the date may not have ended", () => {
    const other = planKey("v2", "2020-01-01");
    store().edit(other, () => step("a"));
    store().sweep("v1", TODAY);
    expect(Object.keys(store().entries)).toEqual([other]);
    store().sweep("v2", TODAY);
    expect(store().entries).toEqual({});
  });

  it("takes a run of the same step back at once", () => {
    store().edit(KEY, () => step("a"));
    store().edit(KEY, () => step("b"), "guests:b");
    store().edit(KEY, () => step("c"), "guests:b");
    expect(store().entries[KEY]?.past).toEqual([EMPTY_PLAN, step("a")]);
    store().undo(KEY);
    expect(store().entries[KEY]?.plan).toEqual(step("a"));
    // After Undo it is a step of its own again.
    store().edit(KEY, () => step("b"), "guests:b");
    expect(store().entries[KEY]?.past).toHaveLength(2);
  });

  it("is gone for the next person, also when the last one never signed out", () => {
    claimPlans("ana");
    store().edit(KEY, () => step("a"));
    claimPlans("ana");
    expect(store().entries[KEY]).toBeDefined();
    claimPlans("ben");
    expect(store().entries).toEqual({});
    expect(localStorage.getItem(SAVED)).toBeNull();
  });

  it("ignores a plan it cannot read", () => {
    localStorage.setItem(SAVED, '{"plan":{"edits":{"a":{"version":"x"}}}}');
    store().reread(KEY);
    expect(store().entries[KEY] ?? NO_ENTRY).toBe(NO_ENTRY);
    localStorage.setItem(SAVED, "not json");
    store().reread(KEY);
    expect(store().entries[KEY]).toBeUndefined();
  });

  it("goes on in memory when the browser stores nothing, and says so", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    store().edit(KEY, () => step("a"));
    expect(store().entries[KEY]?.plan).toEqual(step("a"));
    expect(store().unsaved).toBe(true);
  });
});
