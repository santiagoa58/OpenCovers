import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanAnswer, PlanCheck } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { addParties } from "@/lib/seating-draft";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { mockApi, resetApiMocks } from "@/test/mock-api";
import { runPlanTool, type PlanTool } from "./plan-tools";

const DATE = shiftIso(todayIso(), 1);
const KEY = planKey("v1", DATE);
const party = (id: string, name: string, tables: string[], more: object = {}) => ({
  id,
  guest: { name, contact: `${id}@example.com` },
  time: "19:00",
  partySize: 4,
  tables,
  version: 1,
  date: DATE,
  status: "booked",
  durationMinutes: 120,
  ...more,
});
const table = (id: string, name: string) => ({ id, name, seats: 4, zone: "", shape: "round" });

function setup(answer: (asked: PlanCheck) => Partial<PlanAnswer> = () => ({})) {
  const day = { body: { reservations: [party("lee", "Lee", ["a"]), party("ruiz", "Ruiz", ["b"], { status: "seated" })] } };
  const api = mockApi({
    "GET /v1/venues/v1/reservations/search": day,
    "GET /v1/venues/v1/tables": { body: { tables: [table("a", "T1"), table("b", "T2"), table("c", "T3")] } },
    "GET /v1/venues/v1/config": { body: { slotIntervalMinutes: 15 } },
    "POST /v1/venues/v1/seating-plan/check": (req) => ({
      body: { parties: [], problems: [], summary: { parties: 2, guests: 8, busiest: null }, suggestion: null, ...answer(req.body as PlanCheck) },
    }),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    api,
    day,
    call: (name: PlanTool, input: object, closed?: () => boolean) =>
      // Each call names the day of the plan, as the server has the assistant do. A list names its own.
      runPlanTool(name, name === "reportGuestList" ? input : { date: DATE, ...input }, { venueId: "v1", queryClient, closed }),
  };
}

const plan = () => useSeatingStore.getState().entries[KEY]?.plan;

describe("the assistant's seating plan tools", () => {
  beforeEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", `/?plan=${DATE}`);
  });
  afterEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("throws away the unsaved changes of the days asked for, or of every day, and of no other restaurant", async () => {
    const { call } = setup();
    const later = shiftIso(DATE, 3);
    const change = (plan: Parameters<typeof addParties>[0]) => addParties(plan, [{ clientId: "n1", name: "Sato", time: "19:00", partySize: 2, tables: [] }]);
    for (const key of [KEY, planKey("v1", later), planKey("v2", DATE)]) useSeatingStore.getState().edit(key, change);

    expect(await call("discardSeatingPlan", { date: undefined, dateTo: DATE })).toEqual({ ok: true, discarded: [DATE] });
    expect(Object.keys(useSeatingStore.getState().entries).sort()).toEqual([planKey("v1", later), planKey("v2", DATE)].sort());
    expect(await call("discardSeatingPlan", { date: undefined })).toEqual({ ok: true, discarded: [later] });
    expect(Object.keys(useSeatingStore.getState().entries)).toEqual([planKey("v2", DATE)]);
  });

  it("adds a party once however often it is asked for, and another of the same only when told so", async () => {
    const { call } = setup();
    const sato = { name: "Sato", guests: 2, time: "20:00" };
    await call("editSeatingPlan", { add: [sato, sato] });
    expect(plan()?.added).toHaveLength(1);
    const again = await call("editSeatingPlan", { add: [{ ...sato, name: " sato " }, { name: "Ito", guests: 3, time: "19:30" }] });
    expect(again).toMatchObject({ ok: true, alreadyOnTheDayAndNotAddedAgain: [" sato "] });
    expect(plan()?.added.map((party) => party.name)).toEqual(["Sato", "Ito"]);
    await call("editSeatingPlan", { add: [{ ...sato, another: true }] });
    expect(plan()?.added).toHaveLength(3);
  });

  it("opens the day on screen, and not one that is over", async () => {
    window.history.replaceState(null, "", "/");
    const { call } = setup();
    expect(await call("readSeatingPlan", {})).toMatchObject({ ok: false, code: "no_plan_is_open" });
    expect(await call("openSeatingPlan", { date: shiftIso(todayIso(), -1) })).toMatchObject({ ok: false, code: "day_is_over" });
    expect(window.location.search).toBe("");
    expect(await call("openSeatingPlan", { date: DATE })).toMatchObject({ ok: true, date: DATE, parties: 2, toSettle: 0 });
    expect(window.location.search).toBe(`?plan=${DATE}`);
  });

  it("reads every party by name and table, and never a contact", async () => {
    const { call } = setup();
    const read = await call("readSeatingPlan", {});
    expect(read).toMatchObject({
      list: [
        { partyId: "lee", name: "Lee", tables: ["T1"], guests: 4 },
        { partyId: "ruiz", seated: true },
      ],
    });
    expect(JSON.stringify(read)).not.toContain("example.com");
  });

  it("makes one call one step, with tables by name, and a kept table only when asked", async () => {
    const { api, call } = setup();
    const done = await call("editSeatingPlan", {
      change: [{ partyId: "lee", tables: ["t3"], keepAtTable: true }],
      add: [{ name: "Sato", guests: 2, time: "20:00", tables: ["T1"] }],
    });
    expect(done).toMatchObject({ ok: true, changes: 2 });
    expect(plan()).toMatchObject({ edits: { lee: { tables: ["c"], pinned: true } }, added: [{ name: "Sato", tables: ["a"] }] });
    expect(plan()?.added[0]?.pinned).toBeUndefined();
    useSeatingStore.getState().undo(KEY);
    expect(plan()).toEqual({ edits: {}, added: [] });
    expect(api.writes().every((request) => request.path.endsWith("/check"))).toBe(true);
  });

  it("changes nothing when one part of a call cannot be done", async () => {
    const { call } = setup();
    const move = { partyId: "lee", tables: ["T3"] };
    const refused: [object, string][] = [
      [{ change: [move, { partyId: "nobody", time: "20:00" }] }, "party_not_found"],
      [{ change: [move, { partyId: "lee", tables: ["T9"] }] }, "table_not_found"],
      [{ change: [move, { partyId: "ruiz", time: "20:00" }] }, "seated_party_keeps_its_time"],
      [{ change: [move], remove: ["lee"] }, "booked_party_cannot_be_removed"],
    ];
    for (const [input, code] of refused) expect(await call("editSeatingPlan", input)).toMatchObject({ ok: false, code });
    expect(plan()).toBeUndefined();
  });

  it("says who has left the day since the plan changed them, and can take them out of the plan", async () => {
    const { day, call } = setup();
    await call("editSeatingPlan", { change: [{ partyId: "lee", tables: ["T3"] }] });
    day.body.reservations = [];
    expect(await call("readSeatingPlan", {})).toMatchObject({
      toSettle: 1,
      changedMeanwhile: [{ partyId: "lee", noLongerThisDay: true }],
      list: [{ partyId: "lee", noLongerThisDay: true }],
    });
    expect(await call("editSeatingPlan", { remove: ["lee"] })).toMatchObject({ ok: true, toSettle: 0, changedMeanwhile: [] });
  });

  it("hands over what is wrong with the ways out as changes it can make", async () => {
    const { call } = setup(() => ({
      problems: [{ kind: "no_table", parties: [{ id: "lee" }], fixes: [{ kind: "table", edits: [{ id: "lee", tables: ["c"] }] }] }],
    }));
    expect(await call("openSeatingPlan", { date: DATE })).toMatchObject({
      toSettle: 1,
      problems: [{ kind: "no_table", parties: [{ name: "Lee" }], waysOut: [{ does: "Move to T3", change: [{ partyId: "lee", tables: ["T3"] }] }] }],
    });
  });

  it("marks the ways out that move an arrival, and says whose time a call changed", async () => {
    const { call } = setup(() => ({
      problems: [
        {
          kind: "no_table",
          parties: [{ id: "lee" }],
          fixes: [
            { kind: "table", edits: [{ id: "lee", tables: ["c"] }] },
            { kind: "time", edits: [{ id: "lee", time: "21:00", tables: ["c"] }] },
          ],
        },
      ],
    }));
    const opened = (await call("openSeatingPlan", { date: DATE })) as { problems: { waysOut: { changesArrivalTime?: true }[] }[] };
    expect(opened.problems[0]?.waysOut.map((way) => way.changesArrivalTime ?? false)).toEqual([false, true]);
    expect(await call("editSeatingPlan", { change: [{ partyId: "lee", tables: ["T3"] }] })).toMatchObject({ arrivalTimesChanged: [], joinedIntoOneParty: [] });
    expect(await call("editSeatingPlan", { change: [{ partyId: "lee", time: "21:00" }] })).toMatchObject({
      arrivalTimesChanged: [{ partyId: "lee", name: "Lee", from: "19:00", to: "21:00" }],
    });
  });

  it("puts the engine's suggestion in the plan as one step, with the order the person chose", async () => {
    const asked: PlanCheck[] = [];
    const { call } = setup((check) => {
      asked.push(check);
      const moved = { id: "lee", time: "19:00", partySize: 4, durationMinutes: 120, tables: ["c"], moved: true, overbooking: null };
      return check.mode === "suggest" ? { parties: [moved], suggestion: {} } : {};
    });
    useSeatingStore.getState().setSeatFirst(KEY, "most_guests");
    expect(await call("suggestSeatingPlan", {})).toMatchObject({ ok: true, moved: 1, moves: [{ name: "Lee", from: "T1", to: "T3" }] });
    expect(asked[0]).toMatchObject({ mode: "suggest", seatFirst: "most_guests" });
    expect(plan()?.edits.lee).toEqual({ version: 1, tables: ["c"] });
    await call("suggestSeatingPlan", { seatFirst: "most_parties" });
    expect(useSeatingStore.getState().entries[KEY]?.seatFirst).toBe("most_parties");
  });

  it("does not use a suggestion for a plan the person changed meanwhile", async () => {
    const { call } = setup((check) => {
      if (check.mode === "suggest") {
        useSeatingStore.getState().edit(KEY, (now) => ({ ...now, edits: { lee: { version: 1, time: "21:00" } } }));
      }
      return { suggestion: {} };
    });
    expect(await call("suggestSeatingPlan", {})).toMatchObject({ ok: false, code: "plan_changed_meanwhile" });
  });

  it("changes nothing on another day than the one on screen, nor for a conversation that is over", async () => {
    const { call } = setup();
    const change = [{ partyId: "lee", tables: ["T3"] }];
    const other = shiftIso(DATE, 1);
    for (const name of ["readSeatingPlan", "editSeatingPlan", "suggestSeatingPlan"] as const) {
      expect(await call(name, { date: other, change })).toMatchObject({ ok: false, code: "another_day_is_open", about: DATE });
    }
    expect(await call("editSeatingPlan", { change }, () => true)).toMatchObject({ ok: false, code: "conversation_closed" });
    expect(await call("openSeatingPlan", { date: "2031-02-30" })).toMatchObject({ ok: false, code: "not_a_date" });
    expect(plan()).toBeUndefined();
    expect(window.location.search).toBe(`?plan=${DATE}`);
  });

  it("leaves a plan alone whose answer never came", async () => {
    const { call } = setup();
    useSeatingStore.getState().setSent(KEY, { key: "k", body: { date: DATE, changes: [], create: [], cancel: [] } });
    for (const [name, input] of [
      ["editSeatingPlan", { change: [{ partyId: "lee", tables: [] }] }],
      ["suggestSeatingPlan", {}],
    ] as const) {
      expect(await call(name, input)).toMatchObject({ ok: false, code: "plan_sent_and_not_confirmed" });
    }
  });

  const shownList = () => useSeatingStore.getState().list;

  it("shows a list it read for checking, on the day asked for, and waits for the person", async () => {
    const { call } = setup();
    const rows = [{ asWritten: "Sato x2 20h", name: "Sato", guests: 2, time: "20:00" }];
    const later = shiftIso(DATE, 1);
    const left: string[] = [];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const chat = { venueId: "v1", queryClient, leaveChat: () => left.push("left"), returnToChat: () => left.push("back") };
    const first = runPlanTool("reportGuestList", { rows, date: later }, chat);
    await vi.waitFor(() => expect(shownList()).toMatchObject({ key: KEY, list: { rows, date: later } }));
    expect(left).toEqual(["left"]);
    expect(plan()).toBeUndefined();
    // The person is still checking the first one: another list would take its place unseen.
    expect(await call("reportGuestList", { rows, forDate: later })).toMatchObject({ ok: false, code: "a_list_is_being_checked" });
    expect(window.location.search).toBe(`?plan=${DATE}`);
    // They close it with nothing added: the chat is back and the assistant hears so.
    useSeatingStore.getState().showList(null);
    expect(await first).toMatchObject({ ok: false, code: "the_person_closed_the_list_and_added_none" });
    expect(left).toEqual(["left", "back"]);
    const moved = call("reportGuestList", { rows, forDate: later });
    await vi.waitFor(() => expect(window.location.search).toBe(`?plan=${later}`));
    useSeatingStore.getState().showList(null);
    await moved;
    window.history.replaceState(null, "", "/");
    expect(await call("reportGuestList", { rows })).toMatchObject({ ok: false, code: "which_day" });
  });

  it("finds tables once the person has added the list, as one step, and says where the plan stands", async () => {
    const asked: PlanCheck[] = [];
    const { call } = setup((check) => {
      asked.push(check);
      return check.mode === "suggest" ? { suggestion: {} } : {};
    });
    const rows = [{ asWritten: "Sato x2 20h", name: "Sato", guests: 2, time: "20:00" }];
    const answer = call("reportGuestList", { rows });
    await vi.waitFor(() => expect(shownList()).not.toBeNull());
    // The person adds the party, as the check step does.
    const sato = { clientId: "n1", name: "Sato", time: "20:00", partySize: 2, tables: [] };
    useSeatingStore.getState().edit(KEY, (now) => addParties(now, [sato]), "seat:1");
    shownList()?.answer?.({ count: 1, step: "seat:1" });
    useSeatingStore.getState().showList(null);
    expect(await answer).toMatchObject({ ok: true, date: DATE, addedToThePlan: 1, parties: 3 });
    expect(asked.some((check) => check.mode === "suggest")).toBe(true);
    // The list and its tables are one thing to undo.
    expect(useSeatingStore.getState().entries[KEY]?.past).toHaveLength(1);
  });

  it("shows the parties read from the person's latest files, asked for again so no model reads them twice", async () => {
    const read = { rows: [{ asWritten: "Ito 3 19:30", name: "Ito", guests: 3, time: "19:30" }], skipped: ["Friday"] };
    const api = mockApi({ "POST /v1/venues/v1/assistant/guest-list": { body: read } });
    const queryClient = new QueryClient();
    const files = [{ type: "file" as const, mediaType: "image/jpeg", url: "data:image/jpeg;base64,AA==" }];
    const run = (attached: typeof files) =>
      runPlanTool("reportGuestList", { fromAttachments: true }, { venueId: "v1", queryClient, attachments: () => ({ files: attached, model: "m" }) });
    expect(await run([])).toMatchObject({ ok: false, code: "no_parties_read" });
    const shown = run(files);
    await vi.waitFor(() => expect(shownList()).toMatchObject({ key: KEY, list: read }));
    expect(api.requests.at(-1)?.body).toEqual({ files, model: "m" });
    useSeatingStore.getState().showList(null);
    await shown;
  });
});
