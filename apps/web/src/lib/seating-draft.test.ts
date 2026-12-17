import { describe, expect, it } from "vitest";
import type { Reservation } from "@/lib/api";
import {
  addParties,
  applyEdits,
  applyRequest,
  changedRows,
  checkRequest,
  countChanges,
  EMPTY_PLAN,
  heldDuring,
  inverseRequest,
  isEmptyPlan,
  keepEdit,
  keptAfterSave,
  mailedRows,
  patchParty,
  planRows,
  resetParty,
  type NewParty,
  leftDay,
  type Plan,
} from "./seating-draft";

const TURNS = [
  { upTo: 2, minutes: 90 },
  { upTo: 99, minutes: 120 },
];
const DATE = "2026-12-19";
const stored = (id: string, over: Partial<Reservation> = {}): Reservation => ({
  id,
  venueId: "v",
  date: DATE,
  time: "20:00",
  service: "dinner",
  partySize: 2,
  status: "booked",
  version: 1,
  bookedVia: "staff",
  durationMinutes: 100,
  guest: { name: id, contact: `${id}@example.com` },
  tables: ["t1"],
  ...over,
});
const party = (over: Partial<NewParty> = {}): NewParty => ({
  clientId: "n1",
  name: "Ruiz",
  time: "19:30",
  partySize: 4,
  tables: [],
  ...over,
});
const rowOf = (plan: Plan, day: Reservation[], ref: string) => {
  const row = planRows(plan, day, TURNS).find((candidate) => candidate.ref === ref);
  if (!row) throw new Error(`no row ${ref}`);
  return row;
};

describe("a seating plan over the stored day", () => {
  it("keeps only what differs, and nothing once a value is back where it was", () => {
    const day = [stored("a")];
    const moved = patchParty(EMPTY_PLAN, rowOf(EMPTY_PLAN, day, "a"), {
      tables: ["t2"],
      stay: 120,
    });
    expect(moved.edits).toEqual({
      a: { version: 1, tables: ["t2"], stay: 120 },
    });
    expect(rowOf(moved, day, "a")).toMatchObject({
      tables: ["t2"],
      stay: 120,
      changed: ["tables", "stay"],
      elsewhere: null,
    });
    expect(patchParty(moved, rowOf(moved, day, "a"), { tables: ["t1"], stay: 100 })).toEqual(EMPTY_PLAN);
  });

  it("does not write names or contacts of booked parties", () => {
    const day = [stored("a")];
    const plan = patchParty(EMPTY_PLAN, rowOf(EMPTY_PLAN, day, "a"), {
      tables: ["t2"],
      pinned: true,
    });
    expect(JSON.stringify(plan)).not.toContain("example.com");
    expect(plan.edits.a).toEqual({ version: 1, tables: ["t2"], pinned: true });
  });

  it("a pin is not a change, and goes when the table goes", () => {
    const day = [stored("a")];
    const pinned = patchParty(EMPTY_PLAN, rowOf(EMPTY_PLAN, day, "a"), {
      pinned: true,
    });
    expect(countChanges(pinned)).toBe(0);
    expect(isEmptyPlan(pinned)).toBe(false);
    expect(patchParty(pinned, rowOf(pinned, day, "a"), { tables: [] }).edits.a).toEqual({ version: 1, tables: [] });
  });

  it("gives a new party the usual stay of its size until one is set", () => {
    const plan = addParties(EMPTY_PLAN, [party()]);
    expect(rowOf(plan, [], "n1").stay).toBe(120);
    expect(rowOf(patchParty(plan, rowOf(plan, [], "n1"), { partySize: 2 }), [], "n1").stay).toBe(90);
    expect(resetParty(plan, "n1")).toEqual(EMPTY_PLAN);
  });

  it("marks a party somebody else changed, and keeps or drops the edit on request", () => {
    const plan = patchParty(EMPTY_PLAN, rowOf(EMPTY_PLAN, [stored("a")], "a"), {
      tables: ["t2"],
    });
    const later = [stored("a", { version: 2, time: "20:30" })];
    const row = rowOf(plan, later, "a");
    expect(row).toMatchObject({
      elsewhere: "changed",
      time: "20:30",
      tables: ["t2"],
    });
    // Another edit does not settle it by the way.
    expect(patchParty(plan, row, { stay: 60 }).edits.a?.version).toBe(1);
    expect(rowOf(keepEdit(plan, row), later, "a")).toMatchObject({
      elsewhere: null,
      tables: ["t2"],
    });
    // They moved it to the same table: nothing is left to change.
    const same = [stored("a", { version: 2, tables: ["t2"] })];
    expect(keepEdit(plan, rowOf(plan, same, "a"))).toEqual(EMPTY_PLAN);
  });

  it("keeps a cancelled party in view only while the plan changes it", () => {
    const gone = [stored("a", { status: "cancelled", version: 2 })];
    expect(planRows(EMPTY_PLAN, gone, TURNS)).toEqual([]);
    const plan: Plan = {
      edits: { a: { version: 1, tables: ["t2"] } },
      added: [],
    };
    expect(rowOf(plan, gone, "a").elsewhere).toBe("gone");
    expect(planRows({ edits: { a: { version: 1, pinned: true } }, added: [] }, gone, TURNS)).toEqual([]);
  });

  it("keeps an edit in view when a colleague moved the reservation to another day, and asks nothing about it", () => {
    const plan: Plan = { edits: { a: { version: 1, tables: ["t2"] }, b: { version: 1, pinned: true } }, added: [] };
    expect(leftDay(plan, [])).toEqual(["a"]);
    const unread = planRows(plan, [], TURNS);
    expect(unread).toMatchObject([{ ref: "a", elsewhere: "gone", tables: ["t2"] }]);
    const rows = planRows(plan, [], TURNS, [stored("a", { date: "2026-12-20", version: 2, guest: { name: "Lee" } })]);
    expect(rows).toMatchObject([{ ref: "a", elsewhere: "gone", name: "Lee", time: "20:00" }]);
    expect(checkRequest(plan, rows, DATE, "check", "biggest_groups").parties).toEqual([]);
    expect(applyRequest(plan, rows, DATE).changes).toEqual([]);
  });

  it("asks the engine without names, and lets a pin follow the stored version", () => {
    const day = [stored("a", { version: 3 }), stored("b")];
    const plan: Plan = {
      edits: { a: { version: 1, pinned: true }, b: { version: 1, stay: 60 } },
      added: [party({ contact: "r@example.com" })],
    };
    const body = checkRequest(plan, planRows(plan, day, TURNS), DATE, "check", "most_guests");
    expect(body).toEqual({
      date: DATE,
      mode: "check",
      seatFirst: "most_guests",
      rules: { firstFrom: 3 },
      cancel: [],
      parties: [
        {
          clientId: "n1",
          time: "19:30",
          partySize: 4,
          durationMinutes: 120,
          tables: [],
          // Somebody who is written to keeps a reservation of their own: the engine never joins it with another.
        },
        { id: "a", expectedVersion: 3, pinned: true },
        { id: "b", expectedVersion: 1, durationMinutes: 60 },
      ],
    });
  });

  it("applies a fix to several parties as one plan and pins nobody", () => {
    const day = [stored("a"), stored("b", { tables: ["t2"] })];
    const next = applyEdits(EMPTY_PLAN, planRows(EMPTY_PLAN, day, TURNS), [
      { id: "a", tables: ["t2"] },
      { id: "b", tables: ["t1"], time: "21:00" },
    ]);
    expect(next.edits).toEqual({
      a: { version: 1, tables: ["t2"] },
      b: { version: 1, tables: ["t1"], time: "21:00" },
    });
  });

  it("sends changes and new parties, and the opposite plan puts all of it back", () => {
    const day = [stored("a"), stored("b"), stored("c")];
    const plan: Plan = {
      edits: {
        a: { version: 1, tables: [], time: "21:00" },
        b: { version: 1, stay: 60 },
        c: { version: 1, pinned: true },
      },
      added: [party({ contact: "r@example.com", note: "Birthday" })],
    };
    const rows = planRows(plan, day, TURNS);
    expect(applyRequest(plan, rows, DATE)).toEqual({
      date: DATE,
      changes: [
        { id: "b", expectedVersion: 1, durationMinutes: 60 },
        { id: "a", expectedVersion: 1, tables: [], time: "21:00" },
      ],
      create: [
        {
          clientId: "n1",
          time: "19:30",
          partySize: 4,
          durationMinutes: 120,
          tables: [],
          guest: { name: "Ruiz", contact: "r@example.com" },
          commentary: "Birthday",
        },
      ],
      cancel: [],
    });
    expect(
      inverseRequest(rows, DATE, {
        changed: [
          { id: "a", version: 2 },
          { id: "b", version: 2 },
        ],
        created: [{ id: "new", version: 1 }],
      }),
    ).toEqual({
      date: DATE,
      changes: [
        { id: "b", expectedVersion: 2, durationMinutes: 100 },
        { id: "a", expectedVersion: 2, tables: ["t1"], time: "20:00" },
      ],
      create: [],
      cancel: [{ id: "new", expectedVersion: 1 }],
    });
    expect(changedRows(rows).map((row) => row.ref)).toEqual(["n1", "b", "a"]);
  });

  it("names the guests who get an email: a new time or size, or a new booking, with an address", () => {
    const day = [stored("time"), stored("table"), stored("stay"), stored("size", { guest: { name: "size" } })];
    const plan: Plan = {
      edits: {
        time: { version: 1, time: "21:00" },
        table: { version: 1, tables: ["t9"] },
        stay: { version: 1, stay: 60 },
        size: { version: 1, partySize: 3 },
      },
      added: [party({ contact: "r@example.com" }), party({ clientId: "n2" })],
    };
    const rows = planRows(plan, day, TURNS);
    expect(mailedRows(rows, true).map((row) => row.ref)).toEqual(["n1", "time"]);
    expect(mailedRows(rows, false)).toEqual([]);
  });

  it("counts a party of last night that stays past midnight as holding its table", () => {
    const night = stored("late", {
      date: "2026-12-18",
      time: "23:30",
      durationMinutes: 120,
      tables: ["t5"],
    });
    const plan = addParties(EMPTY_PLAN, [party({ time: "01:00" })]);
    const day = [stored("a", { time: "02:00" }), stored("b", { time: "03:00", tables: ["t7"] })];
    const rows = planRows(plan, day, TURNS);
    expect(heldDuring(rowOf(plan, day, "n1"), rows, [night, ...day], DATE, TURNS)).toEqual(
      new Map([
        ["t1", 220],
        ["t5", 90],
      ]),
    );
  });
});

describe("what a saved plan leaves", () => {
  it("keeps the pins and the rules about the reservations that are still there, by their ids", () => {
    const plan: Plan = {
      edits: {
        a: { version: 1, tables: ["t2"], pinned: true },
        b: { version: 1, tables: ["t3"] },
        c: { version: 4, pinned: true },
        gone: { version: 2, pinned: true },
      },
      added: [
        party({ clientId: "n1", tables: ["t4"], pinned: true }),
        party({ clientId: "n2", tables: [] }),
        party({ clientId: "n3", tables: ["t5"], members: [
          { clientId: "gone", name: "One", time: "19:30", partySize: 2, version: 2 },
          { clientId: "m2", name: "Two", time: "19:30", partySize: 2 },
        ] }),
      ],
      rules: {
        shareUpTo: 1,
        firstFrom: 4,
        otherTimes: "later",
        shareSets: [["a", "n2", "gone"], ["gone", "b"]],
        keepApart: [["n1", "c"], ["b", "gone"]],
      },
    };
    const saved = {
      changed: [{ id: "a", version: 2 }, { id: "b", version: 2 }],
      created: [{ clientId: "n1", id: "r1", version: 1 }, { clientId: "n2", id: "r2", version: 1 }, { clientId: "n3", id: "r3", version: 1 }],
    };
    expect(keptAfterSave(plan, saved)).toEqual({
      edits: { a: { version: 2, pinned: true }, c: { version: 4, pinned: true }, r1: { version: 1, pinned: true } },
      added: [],
      rules: { shareUpTo: 1, firstFrom: 4, otherTimes: "later", shareSets: [["a", "r2"]], keepApart: [["r1", "c"]] },
    });
    // Nothing of a guest is kept, and a saved plan without instructions leaves nothing.
    expect(JSON.stringify(keptAfterSave(plan, saved))).not.toContain("One");
    expect(isEmptyPlan(keptAfterSave({ edits: { b: { version: 1, tables: ["t3"] } }, added: [party()] }, { changed: [{ id: "b", version: 2 }], created: [{ clientId: "n1", id: "r1", version: 1 }] }))).toBe(true);
  });

  it("asks the engine to keep the pinned parties of the saved day where they are", () => {
    const kept = keptAfterSave({ edits: { a: { version: 1, tables: ["t2"], pinned: true } }, added: [] }, { changed: [{ id: "a", version: 2 }], created: [] });
    const day = [stored("a", { version: 2, tables: ["t2"] })];
    const rows = planRows(kept, day, TURNS);
    expect(changedRows(rows)).toEqual([]);
    expect(checkRequest(kept, rows, DATE, "suggest", "biggest_groups").parties).toEqual([{ id: "a", expectedVersion: 2, pinned: true }]);
  });
});
