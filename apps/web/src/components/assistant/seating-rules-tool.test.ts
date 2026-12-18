import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlanAnswer, PlanCheck } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { mockApi, resetApiMocks } from "@/test/mock-api";
import { runPlanTool } from "./plan-tools";

const DATE = shiftIso(todayIso(), 1);
const KEY = planKey("v1", DATE);
const party = (id: string, name: string, partySize: number, tables: string[]) => ({
  id,
  guest: { name, contact: "" },
  time: "19:00",
  partySize,
  tables,
  version: 1,
  date: DATE,
  status: "booked",
  durationMinutes: 120,
});

/** One table of four, a family at it, and three people coming alone who have none yet. */
function setup(answer: (asked: PlanCheck) => Partial<PlanAnswer>) {
  const asked: PlanCheck[] = [];
  mockApi({
    "GET /v1/venues/v1/reservations/search": {
      body: { reservations: [party("lee", "Lee", 4, ["a"]), party("al", "Al", 1, []), party("bo", "Bo", 1, []), party("cy", "Cy", 1, [])] },
    },
    "GET /v1/venues/v1/tables": { body: { tables: [{ id: "a", name: "T1", seats: 4, zone: "", shape: "round" }, { id: "b", name: "T2", seats: 4, zone: "", shape: "round" }] } },
    "GET /v1/venues/v1/config": { body: { slotIntervalMinutes: 15 } },
    "POST /v1/venues/v1/seating-plan/check": (req) => {
      const check = req.body as PlanCheck;
      asked.push(check);
      return { body: { parties: [], problems: [], summary: { parties: 4, guests: 7, busiest: null }, suggestion: null, ...answer(check) } };
    },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    asked,
    call: (input: object) => runPlanTool("setSeatingRules", { date: DATE, ...input }, { venueId: "v1", queryClient }),
  };
}

const at = (id: string, tables: string[]) => ({ id, time: "19:00", partySize: 1, durationMinutes: 120, tables, moved: tables.length > 0, joined: false, overbooking: null });
const plan = () => useSeatingStore.getState().entries[KEY]?.plan;

describe("the assistant's seating instructions", () => {
  beforeEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", `/?plan=${DATE}`);
  });
  afterEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("records who may sit together and who sits apart, seats again with them, and says who is left and why", async () => {
    const { asked, call } = setup((check) =>
      check.mode === "suggest"
        ? {
            parties: [at("al", ["b"]), at("bo", ["c"]), at("cy", [])],
            suggestion: { sharing: { parties: 2, guests: 2, tables: ["b"] }, leftOut: [{ id: "cy", reason: "kept_apart" }], shareOption: null },
          }
        : {},
    );
    const done = await call({ mayShare: [["al", "bo"]], keepApart: [["al", "cy"]] });
    expect(plan()?.rules).toEqual({ shareSets: [["al", "bo"]], keepApart: [["al", "cy"]] });
    expect(asked.find((one) => one.mode === "suggest")?.rules).toEqual({
      shareSets: [[{ id: "al" }, { id: "bo" }]],
      keepApart: [[{ id: "al" }, { id: "cy" }]],
      firstFrom: 3,
    });
    expect(done).toMatchObject({
      ok: true,
      newlySeated: 2,
      seatedTogether: { parties: 2, tables: ["b"] },
      withoutTable: [{ partyId: "cy", name: "Cy", reason: "kept_apart" }],
      optionsForThePerson: [{ option: "add_tables_from_the_plan" }],
    });
    expect(plan()?.edits.al).toMatchObject({ tables: ["b"] });
    // The instructions and the tables they gave are two steps: the tables go first.
    useSeatingStore.getState().undo(KEY);
    expect(plan()).toEqual({ edits: {}, added: [], rules: { shareSets: [["al", "bo"]], keepApart: [["al", "cy"]] } });
  });

  it("offers seating small parties together with what it would do, and lets it be taken back", async () => {
    const { call } = setup((check) =>
      check.mode === "suggest"
        ? { parties: [at("al", []), at("bo", []), at("cy", [])], suggestion: { leftOut: [], shareOption: { upTo: 1, parties: 3, guests: 3, tables: 1, unseated: 0 } } }
        : {},
    );
    expect(await call({ firstFrom: 4 })).toMatchObject({
      optionsForThePerson: [{ option: "seat_small_parties_together", shareUpTo: 1, tablesTheyWouldUse: 1, tablesOtherwise: 3, stillWithoutTable: 0 }, { option: "add_tables_from_the_plan" }],
    });
    await call({ shareUpTo: 1 });
    expect(plan()?.rules).toEqual({ shareUpTo: 1, firstFrom: 4 });
    await call({ shareUpTo: null });
    expect(plan()?.rules).toEqual({ firstFrom: 4 });
  });

  it("keeps the times the person allows, sends them with each question, and a new choice replaces the old", async () => {
    const { asked, call } = setup(() => ({}));
    await call({ otherTimes: "later" });
    expect(plan()?.rules).toEqual({ otherTimes: "later" });
    expect(asked.at(-1)?.rules).toEqual({ firstFrom: 3, otherTimes: "later" });
    await call({ firstFrom: 4 });
    expect(plan()?.rules).toEqual({ firstFrom: 4, otherTimes: "later" });
    expect(await call({ otherTimes: "any" })).toMatchObject({ rules: { otherTimes: "any", firstFrom: 4 } });
    expect(plan()?.rules).toEqual({ firstFrom: 4, otherTimes: "any" });
    await call({ otherTimes: null });
    expect(plan()?.rules).toEqual({ firstFrom: 4 });
  });

  it("reports every rule in force by name, and what holds when nobody set one", async () => {
    const { call } = setup(() => ({}));
    const read = () => runPlanTool("readSeatingPlan", { date: DATE }, { venueId: "v1", queryClient: new QueryClient() });
    expect(await read()).toMatchObject({
      rules: { seatTogether: "nobody", mayShare: [], keepApart: [], firstFrom: 3, otherTimes: "only_when_asked" },
    });
    await call({ mayShare: [["al", "bo"]], keepApart: [["lee", "cy"]] });
    // Another conversation reads the plan later: the rules are still there, without being told again.
    expect(await read()).toMatchObject({
      rules: {
        seatTogether: "nobody",
        mayShare: [[{ partyId: "al", name: "Al" }, { partyId: "bo", name: "Bo" }]],
        keepApart: [[{ partyId: "lee", name: "Lee" }, { partyId: "cy", name: "Cy" }]],
      },
    });
  });

  it("replaces the instruction two parties had with the new one, either way", async () => {
    const { call } = setup(() => ({}));
    await call({ mayShare: [["al", "bo", "cy"]] });
    await call({ keepApart: [["al", "bo"]] });
    expect(plan()?.rules).toEqual({ shareSets: [["bo", "cy"], ["al", "cy"]], keepApart: [["al", "bo"]] });
    await call({ mayShare: [["al", "bo"]] });
    expect(plan()?.rules).toEqual({ shareSets: [["bo", "cy"], ["al", "cy"], ["al", "bo"]] });
  });

  it("joins nobody without a rule, and says whom a rule joined; a new rule takes apart what the old one joined", async () => {
    const together = { ...at("al", ["b"]), joined: true };
    const { call } = setup((check) =>
      check.mode === "suggest" && check.rules?.shareUpTo === 1 ? { parties: [together, { ...at("bo", ["b"]), joined: true }, at("cy", [])] } : { parties: [at("al", ["b"]), at("bo", []), at("cy", [])] },
    );
    expect(await call({ firstFrom: 4 })).toMatchObject({ joinedIntoOneParty: [], arrivalTimesChanged: [], rules: { seatTogether: "nobody" } });
    expect(plan()?.added).toEqual([]);
    expect(await call({ shareUpTo: 1 })).toMatchObject({ joinedIntoOneParty: [{ names: ["Al", "Bo"], guests: 2, time: "19:00" }], arrivalTimesChanged: [] });
    expect(plan()?.added).toHaveLength(1);
    await call({ shareUpTo: null });
    // Al and Bo are booked: taken apart, each is its own reservation again.
    expect(plan()?.added).toEqual([]);
    expect(plan()?.split).toBeUndefined();
  });

  it("changes nothing when it names a party the plan does not have", async () => {
    const { call } = setup(() => ({}));
    expect(await call({ keepApart: [["al", "nobody"]], shareUpTo: 1 })).toMatchObject({ ok: false, code: "party_not_found", about: "nobody" });
    expect(plan()).toBeUndefined();
  });
});
