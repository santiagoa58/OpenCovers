import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlanCheck, PlanProblem } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks, type MockResponse } from "@/test/mock-api";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { SeatingPlanView } from "./plan-view";

const DATE = shiftIso(todayIso(), 1);
const KEY = planKey("v1", DATE);
const party = (id: string, name: string, time: string, partySize: number, tables: string[], version = 1) => ({
  id,
  guest: { name, contact: `${id}@example.com` },
  time,
  partySize,
  tables,
  version,
  date: DATE,
  status: "booked",
  durationMinutes: 120,
});
const table = (id: string, seats: number) => ({ id, name: id, seats, zone: "", shape: "round" });

function setup({
  day = () => [party("lee", "Lee", "19:00", 4, ["T1"]), party("ruiz", "Ruiz", "19:30", 2, ["T2"])],
  problems = () => [],
  suggest,
  apply = { body: { applied: true, changed: [{ id: "lee", version: 2 }], created: [], cancelled: [] } },
}: {
  day?: () => unknown[];
  problems?: (asked: PlanCheck) => PlanProblem[];
  suggest?: { id: string; tables: string[] }[];
  apply?: MockResponse | (() => MockResponse);
} = {}) {
  const api = mockApi({
    "GET /v1/venues/v1/reservations": () => ({ body: { reservations: day() } }),
    "GET /v1/venues/v1/reservations/search": () => ({ body: { reservations: day() } }),
    "GET /v1/venues/v1/tables": { body: { tables: [table("T1", 4), table("T2", 2), table("T3", 4)] } },
    "GET /v1/venues/v1/services": { body: { services: [{ name: "Dinner", days: [1, 2, 3, 4, 5, 6, 7], openStart: "18:00", openEnd: "22:00" }] } },
    "GET /v1/venues/v1/config": { body: { notificationsEnabled: true, resendConfigured: true, slotIntervalMinutes: 15 } },
    "GET /v1/venues/v1/availability": { body: { availability: { Dinner: [{ time: "19:00", available: false }] } } },
    "POST /v1/venues/v1/seating-plan/check": (req) => {
      const asked = req.body as PlanCheck;
      const moved =
        asked.mode === "suggest"
          ? (suggest ?? []).map((edit) => ({ ...edit, time: "19:00", partySize: 4, durationMinutes: 120, moved: true, overbooking: null }))
          : [];
      return {
        body: {
          parties: moved,
          problems: problems(asked),
          summary: { parties: 2, guests: 6, busiest: null },
          suggestion: asked.mode === "suggest" ? { complete: true } : null,
        },
      };
    },
    "POST /v1/venues/v1/seating-plan": apply,
  });
  renderWithApp(<SeatingPlanView venueId="v1" date={DATE} />);
  return { api, user: userEvent.setup() };
}

async function row(id: string) {
  await screen.findByTestId("plan-status");
  return within(document.getElementById(`plan-party-${id}`) as HTMLElement);
}
const status = () => screen.getByTestId("plan-status");
const move = (id: string, tables: string[], version = 1) =>
  useSeatingStore.getState().edit(KEY, (plan) => ({ ...plan, edits: { ...plan.edits, [id]: { version, tables } } }));

describe("SeatingPlanView", () => {
  beforeEach(() => useSeatingStore.getState().forget());
  afterEach(() => {
    useSeatingStore.getState().forget();
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("offers the smallest way out first, keeps the others behind a button, and never names the party to itself", async () => {
    const { user } = setup({
      day: () => [party("lee", "Lee", "19:00", 4, []), party("ruiz", "Ruiz", "19:30", 2, ["T2"])],
      problems: (asked) =>
        asked.parties.some((one) => "id" in one && one.id === "lee" && one.tables?.length)
          ? []
          : [
              {
                kind: "no_table",
                parties: [{ id: "lee" }],
                fixes: [
                  { kind: "table", edits: [{ id: "lee", tables: ["T3"] }] },
                  {
                    kind: "move",
                    edits: [
                      { id: "ruiz", tables: ["T3"] },
                      { id: "lee", tables: ["T1"] },
                    ],
                  },
                  { kind: "time", edits: [{ id: "lee", time: "20:00", tables: ["T1"] }] },
                ],
              },
            ],
    });
    const lee = await row("lee");
    expect(await lee.findByRole("button", { name: "Seat at T3" })).toBeInTheDocument();
    expect(lee.getByText("Needs a table")).toBeInTheDocument();
    expect(lee.queryByRole("button", { name: "Move Ruiz to T3 and use T1" })).toBeNull();
    await user.click(lee.getByRole("button", { name: "2 other options" }));
    expect(lee.getByRole("button", { name: "Move Ruiz to T3 and use T1" })).toBeInTheDocument();
    expect(lee.getByRole("button", { name: "Change the time to 20:00, at T1" })).toBeInTheDocument();
    expect(status()).toHaveTextContent("1 without a table");
    expect(screen.queryByRole("button", { name: "Review and apply" })).toBeNull();

    await user.click(lee.getByRole("button", { name: "Seat at T3" }));
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    // A way out is not a wish: the suggestion may still move the party.
    expect(useSeatingStore.getState().entries[KEY]?.plan.edits.lee).toMatchObject({ tables: ["T3"] });
    expect(useSeatingStore.getState().entries[KEY]?.plan.edits.lee?.pinned).toBeUndefined();
  });

  it("says a clash under one party and marks both", async () => {
    setup({
      problems: () => [
        {
          kind: "table_clash",
          parties: [{ id: "lee" }, { id: "ruiz" }],
          tables: ["T1"],
          from: "19:30",
          to: "21:00",
          fixes: [{ kind: "table", edits: [{ id: "ruiz", tables: ["T3"] }] }],
        },
      ],
    });
    const lee = await row("lee");
    expect(await lee.findByText("Shares T1 with Ruiz from 19:30 to 21:00.")).toBeInTheDocument();
    expect(lee.getByRole("button", { name: "Move Ruiz to T3" })).toBeInTheDocument();
    const ruiz = await row("ruiz");
    expect(ruiz.getByText("Has a conflict")).toBeInTheDocument();
    expect(ruiz.queryByText(/Shares/)).toBeNull();
    expect(status()).toHaveTextContent("1 conflict");
  });

  it("seats the biggest groups first unless told otherwise, and uses a suggestion as one step", async () => {
    const { api, user } = setup({
      suggest: [
        { id: "lee", tables: ["T3"] },
        { id: "ruiz", tables: ["T1"] },
      ],
    });
    await user.click(await screen.findByRole("button", { name: "Suggest tables" }));
    const asked = () =>
      api
        .calls("POST", "/v1/venues/v1/seating-plan/check")
        .map((call) => call.body as PlanCheck)
        .filter((body) => body.mode === "suggest");
    expect(asked()[0]?.seatFirst).toBe("biggest_groups");
    await user.click(await screen.findByRole("button", { name: "Not now" }));
    expect(status()).toHaveTextContent("No changes");

    await user.selectOptions(screen.getByLabelText("Seat first"), "Most parties");
    await user.click(screen.getByRole("button", { name: "Suggest tables" }));
    await user.click(await screen.findByRole("button", { name: "Use this" }));
    expect(asked()[1]?.seatFirst).toBe("most_parties");
    expect(status()).toHaveTextContent("2 changes");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(status()).toHaveTextContent("No changes");
  });

  it("applies the plan and forgets the draft", async () => {
    move("lee", ["T3"]);
    const { api, user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Review and apply" }));
    const review = within(screen.getByRole("dialog"));
    expect(review.getByText("1 table change")).toBeInTheDocument();
    expect(review.getByText("No guest gets an email.")).toBeInTheDocument();
    await user.click(review.getByRole("button", { name: "Apply plan" }));
    expect(await screen.findByText("Seating plan applied")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/seating-plan")[0]?.body).toMatchObject({
      date: DATE,
      changes: [{ id: "lee", expectedVersion: 1, tables: ["T3"] }],
      create: [],
      cancel: [],
    });
    expect(useSeatingStore.getState().entries[KEY]).toBeUndefined();
  });

  it("names the guests who get an email when their time changes", async () => {
    useSeatingStore.getState().edit(KEY, (plan) => ({ ...plan, edits: { lee: { version: 1, time: "20:00" } } }));
    const { user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Review and apply" }));
    expect(screen.getByTestId("plan-emails")).toHaveTextContent("1 guest gets an email: Lee");
  });

  it("keeps the plan and says why when the server refuses it", async () => {
    move("lee", ["T3"]);
    const { user } = setup({ apply: { status: 409, body: { code: "table_unavailable", message: "table_unavailable" } } });
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Review and apply" }));
    await user.click(screen.getByRole("button", { name: "Apply plan" }));
    expect(await screen.findByText("Couldn't apply the plan. Nothing was changed.")).toBeInTheDocument();
    expect(status()).toHaveTextContent("1 change");
  });

  it("asks again with the very same request when no answer came", async () => {
    move("lee", ["T3"]);
    let answers = 0;
    const { api, user } = setup({
      apply: () =>
        answers++ === 0
          ? { status: 503, body: { code: "unavailable", message: "unavailable" } }
          : { body: { applied: true, changed: [{ id: "lee", version: 2 }], created: [], cancelled: [] } },
    });
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Review and apply" }));
    await user.click(screen.getByRole("button", { name: "Apply plan" }));
    await waitFor(() => expect(status()).toHaveTextContent("Not confirmed"));
    expect(screen.getByRole("button", { name: "Add party" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Seating plan applied")).toBeInTheDocument();
    const [first, second] = api.calls("POST", "/v1/venues/v1/seating-plan");
    expect(second?.body).toEqual(first?.body);
    expect(second?.headers["Idempotency-Key"]).toBe(first?.headers["Idempotency-Key"]);
  });

  it("asks whose version counts when a colleague changed a party of the plan", async () => {
    move("lee", ["T3"]);
    const { user } = setup({ day: () => [party("lee", "Lee", "19:00", 3, ["T1"], 2)] });
    const lee = await row("lee");
    expect(lee.getByText("A colleague changed this reservation after you started.")).toBeInTheDocument();
    await user.click(lee.getByRole("button", { name: "Keep my edit" }));
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    expect(useSeatingStore.getState().entries[KEY]?.plan.edits.lee).toMatchObject({ version: 2, tables: ["T3"] });
  });

  it("adds a party to the plan without writing a reservation", async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole("button", { name: "Add party" }));
    const form = within(screen.getByRole("dialog"));
    await user.type(form.getByLabelText("Guest name"), "Sato");
    await user.click(form.getByRole("button", { name: "Add to plan" }));
    expect(form.getByText("Pick an arrival time.")).toBeInTheDocument();
    await user.selectOptions(form.getByLabelText("Arrival time"), "19:00");
    await user.click(form.getByRole("button", { name: "Add to plan" }));
    expect(status()).toHaveTextContent("1 change");
    expect(screen.getByText("Sato", { selector: "li *" })).toBeInTheDocument();
    expect(api.writes().every((call) => call.path.endsWith("/check"))).toBe(true);
  });
});
