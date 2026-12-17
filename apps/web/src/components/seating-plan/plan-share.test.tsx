import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlanApply, PlanCheck } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { SeatingPlanView } from "./plan-view";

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
const table = (id: string, seats: number) => ({ id, name: id, seats, zone: "", shape: "round" });
const ALONE = ["al", "bo", "cy"];
const alone = (clientId: string, name: string) => ({ clientId, name, time: "19:00", partySize: 1, tables: [] });
const ADDED = [alone("al", "Al"), alone("bo", "Bo"), alone("cy", "Cy")];

/**
 * Three people coming alone, added from a list, and one table of four with a family at it. Asked to seat them, the
 * engine gives each one a table of its own when it can, so none, and offers seating them together; once that is
 * allowed, all three sit at T2, which joins them into one party.
 */
function setup() {
  const asked: PlanCheck[] = [];
  const applied: PlanApply[] = [];
  useSeatingStore.getState().edit(KEY, (draft) => ({ ...draft, added: ADDED }));
  mockApi({
    "GET /v1/venues/v1/reservations": () => ({ body: { reservations: [party("lee", "Lee", 4, ["T1"])] } }),
    "GET /v1/venues/v1/reservations/search": () => ({ body: { reservations: [party("lee", "Lee", 4, ["T1"])] } }),
    "GET /v1/venues/v1/tables": { body: { tables: [table("T1", 4), table("T2", 4), table("T3", 4)] } },
    "GET /v1/venues/v1/services": { body: { services: [{ name: "Dinner", days: [1, 2, 3, 4, 5, 6, 7], openStart: "18:00", openEnd: "22:00" }] } },
    "GET /v1/venues/v1/config": { body: { notificationsEnabled: false, resendConfigured: false, slotIntervalMinutes: 15 } },
    "POST /v1/venues/v1/seating-plan/check": (req) => {
      const check = req.body as PlanCheck;
      asked.push(check);
      const together = check.rules?.shareUpTo === 1;
      const here = ALONE.filter((id) => check.parties.some((one) => "clientId" in one && one.clientId === id));
      const answer = (clientId: string) => ({
        clientId, time: "19:00", partySize: 1, durationMinutes: 120, tables: together ? ["T2"] : [], moved: together, joined: together, overbooking: null,
      });
      return {
        body: {
          parties: check.mode === "suggest" ? here.map(answer) : [],
          problems: check.mode === "check" ? here.map((clientId) => ({ kind: "no_table", parties: [{ clientId }], fixes: [] })) : [],
          summary: { parties: 4, guests: 7, busiest: null },
          suggestion:
            check.mode === "suggest"
              ? {
                  sharing: together ? { parties: 3, guests: 3, tables: ["T2"] } : null,
                  leftOut: together ? [] : here.map((clientId) => ({ clientId, reason: "full" })),
                  shareOption: together ? null : { upTo: 1, parties: 3, guests: 3, tables: 1, unseated: 0 },
                }
              : null,
        },
      };
    },
    "GET /v1/venues/v1/layouts": {
      body: {
        version: 0, layouts: [], schedules: [], extraTables: [], choices: [], needTable: [], undo: null,
        on: { layoutId: null, changes: { closed: [], extra: [], joins: [], moved: [] }, changed: false, reason: "normal", choiceId: null, scheduleId: null, until: null, lastDate: null, by: null, otherwise: null },
      },
    },
    "POST /v1/venues/v1/seating-plan": (req) => {
      applied.push(req.body as PlanApply);
      return { body: { applied: true, changed: [{ id: "lee", version: 2 }], created: [], cancelled: [] } };
    },
  });
  renderWithApp(<SeatingPlanView venueId="v1" date={DATE} />);
  return { asked, applied, user: userEvent.setup() };
}

const status = () => screen.getByTestId("plan-status");
const plan = () => useSeatingStore.getState().entries[KEY]?.plan;
const lastSuggest = (asked: PlanCheck[]) => asked.filter((one) => one.mode === "suggest").at(-1);

async function openRules(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByTestId("plan-status");
  await user.click(screen.getByRole("button", { name: /Seating rules/ }));
}

describe("seating rules in the plan", () => {
  beforeEach(() => useSeatingStore.getState().forget());
  afterEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("offers seating people coming alone together, says what it does, and joins them only once it is tapped", async () => {
    const { asked, user } = setup();
    await openRules(user);
    // Seating again for any reason: here, a change of who goes first.
    await user.selectOptions(screen.getByLabelText("Larger parties first"), "2");
    expect(
      await screen.findByText("Everyone gets a table. Those arriving at the same time become one party, at 1 table instead of 3."),
    ).toBeInTheDocument();
    expect(lastSuggest(asked)?.rules).toEqual({ firstFrom: 2 });
    expect(plan()?.added).toHaveLength(3);

    await user.click(screen.getByRole("button", { name: "Seat people coming alone together" }));
    expect(await screen.findByText("3 people coming alone sit together at T2")).toBeInTheDocument();
    expect(lastSuggest(asked)?.rules).toEqual({ shareUpTo: 1, firstFrom: 2 });
    // One party, one reservation: everybody's guests, named after all of them, and who it is made of.
    expect(plan()?.added).toEqual([
      expect.objectContaining({ clientId: "joined-al", name: "Al · Bo · Cy", partySize: 3, tables: ["T2"], members: ADDED.map(({ tables: _, ...member }) => member) }),
    ]);
    const joined = within(document.getElementById("plan-party-joined-al") as HTMLElement);
    expect(joined.getByText("Joined from 3 parties")).toBeInTheDocument();
    // The engine checks it as one party of three.
    await waitFor(() => expect(asked.at(-1)?.parties).toEqual([expect.objectContaining({ clientId: "joined-al", partySize: 3, tables: ["T2"] })]));

    // One Undo takes back the instruction and what it did: each one is back as it was added, and nothing is said of it.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(plan()?.added).toEqual(ADDED);
    expect(plan()?.rules).toEqual({ firstFrom: 2 });
    expect(screen.queryByText("3 people coming alone sit together at T2")).not.toBeInTheDocument();
  });

  it("seats a party with another by hand, never with one kept apart, and separates them again", async () => {
    const { asked, user } = setup();
    await screen.findByTestId("plan-status");
    await user.click(within(document.getElementById("plan-party-al") as HTMLElement).getAllByRole("button")[0] as HTMLElement);
    const sheet = within(await screen.findByRole("dialog"));
    await user.selectOptions(sheet.getByLabelText("Keep apart from"), "bo");
    expect(plan()?.rules?.keepApart).toEqual([["al", "bo"]]);
    await waitFor(() => expect(lastSuggest(asked)?.rules?.keepApart).toEqual([[{ clientId: "al" }, { clientId: "bo" }]]));
    const seatWith = sheet.getByLabelText("Seat with");
    expect(within(seatWith).queryByRole("option", { name: /Bo/ })).toBeNull();
    await user.selectOptions(seatWith, "cy");
    expect(plan()?.added.map((one) => [one.clientId, one.name, one.partySize])).toEqual([["joined-al", "Al · Cy", 2], ["bo", "Bo", 1]]);
    const joined = within(await screen.findByRole("dialog"));
    expect(joined.getByText("Al")).toBeInTheDocument();
    await user.click(joined.getByRole("button", { name: "Separate" }));
    expect(plan()?.added.map((one) => [one.clientId, one.partySize, one.tables])).toEqual([["al", 1, []], ["cy", 1, []], ["bo", 1, []]]);
  });

  it("lists the pairs under Seating rules, each one taken back on its own", async () => {
    const { user } = setup();
    act(() => useSeatingStore.getState().edit(KEY, (draft) => ({ ...draft, rules: { keepApart: [["al", "cy"]], shareSets: [["al", "bo"]] } })));
    await openRules(user);
    expect(screen.getByText("Al and Bo can sit together")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove: Al and Cy sit apart" }));
    expect(plan()?.rules).toEqual({ shareSets: [["al", "bo"]] });
  });

  it("saves the plan with parties still waiting for a table, and says so", async () => {
    const { applied, user } = setup();
    await screen.findByTestId("plan-status");
    act(() => useSeatingStore.getState().edit(KEY, (draft) => ({ ...draft, edits: { lee: { version: 1, tables: ["T3"] } } })));
    await waitFor(() => expect(status()).toHaveTextContent("3 parties will be saved without a table"), { timeout: 3000 });
    // The button says what saving does: the three new parties become reservations.
    await user.click(screen.getByRole("button", { name: "Book 3 reservations" }));
    const review = within(await screen.findByRole("dialog", { name: /^Book 3 reservations for / }));
    expect(review.getByText("3 parties saved without a table")).toBeInTheDocument();
    await user.click(review.getByRole("button", { name: "Book 3 reservations" }));
    await waitFor(() => expect(applied).toHaveLength(1));
    expect(applied[0]?.changes).toEqual([{ id: "lee", expectedVersion: 1, tables: ["T3"] }]);
    await waitFor(() => expect(useSeatingStore.getState().saved).toMatchObject({ booked: 3, changed: 1, without: 3 }));
  });
});
