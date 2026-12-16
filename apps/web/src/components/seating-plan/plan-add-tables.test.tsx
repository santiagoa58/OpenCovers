import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NavigationProvider } from "@/components/layout/navigation";
import type { PlanCheck } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useSeatingStore } from "@/stores/seating-store";
import { SeatingPlanView } from "./plan-view";

const DATE = shiftIso(todayIso(), 1);
const table = (id: string, seats: number) => ({ id, name: id, seats, zone: "", shape: "round" });

beforeEach(() => useSeatingStore.getState().forget());
afterEach(() => {
  useSeatingStore.getState().forget();
  window.history.replaceState(null, "", "/");
  resetApiMocks();
});

/** A room of one table: the first party of the list gets it, the second only once another table is added. */
function setup() {
  const tables = [table("T1", 4)];
  const api = mockApi({
    "GET /v1/venues/v1/reservations": { body: { reservations: [] } },
    "GET /v1/venues/v1/reservations/search": { body: { reservations: [] } },
    "GET /v1/venues/v1/tables": () => ({ body: { tables } }),
    "POST /v1/venues/v1/tables": (req) => {
      const body = req.body as { id: string; name: string; seats: number };
      tables.push(table(body.id, body.seats));
      return { body: { tables } };
    },
    "PATCH /v1/venues/v1/tables/T2/layout": { body: {} },
    "GET /v1/venues/v1/services": { body: { services: [{ name: "Dinner", days: [1, 2, 3, 4, 5, 6, 7], openStart: "18:00", openEnd: "22:00" }] } },
    "GET /v1/venues/v1/config": { body: { notificationsEnabled: false, resendConfigured: false, slotIntervalMinutes: 15 } },
    "GET /v1/venues/v1/availability": { body: { availability: {} } },
    "POST /v1/venues/v1/seating-plan/check": (req) => {
      const asked = req.body as PlanCheck;
      const free = tables.map((one) => one.id);
      const added = asked.parties.flatMap((party) => ("clientId" in party ? [party] : []));
      const parties = added.map((party, index) => ({
        clientId: party.clientId,
        time: party.time,
        partySize: party.partySize,
        durationMinutes: 120,
        tables: asked.mode === "suggest" && free[index] ? [free[index]] : (party.tables ?? []),
        moved: asked.mode === "suggest" && Boolean(free[index]),
        overbooking: null,
      }));
      const waiting = parties.filter((party) => party.tables.length === 0);
      return {
        body: {
          parties: asked.mode === "suggest" ? parties : [],
          problems: waiting.map((party) => ({ kind: "no_table", parties: [{ clientId: party.clientId }], fixes: [] })),
          summary: { parties: parties.length, guests: 6, busiest: null },
          suggestion: asked.mode === "suggest" ? { complete: true, shorterVisits: null } : null,
        },
      };
    },
    "GET /v1/venues/v1/assistant/models": { body: { models: [{ id: "m", name: "M", documents: true }], defaultModel: "m", maxAttachmentBytes: 1_000_000 } },
    "POST /v1/venues/v1/assistant/guest-list": {
      body: { rows: [{ asWritten: "Sato 4 20h", name: "Sato", guests: 4, time: "20:00" }, { asWritten: "Okafor 2 20h", name: "Okafor", guests: 2, time: "20:00" }] },
    },
  });
  renderWithApp(
    <NavigationProvider value={{ goTo: () => {}, role: "admin" }}>
      <SeatingPlanView venueId="v1" date={DATE} />
    </NavigationProvider>,
  );
  return { api, user: userEvent.setup() };
}

it("seats the list at once, and adds a table from the plan without losing what is not saved", async () => {
  const { api, user } = setup();
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  const check = within(await screen.findByRole("dialog", { name: "Check the list" }));
  await user.click(check.getByRole("button", { name: "Add 2 parties to the plan" }));

  // The tables are given at once, and what is left is said in one line with the ways out.
  const done = await screen.findByText("1 party has no table yet");
  const line = within(done.closest("[role=status], [role=alert], div") as HTMLElement);
  expect(screen.getByText("1 party got a table of its own. Nobody's time or visit changed.")).toBeInTheDocument();
  expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved");

  await user.click(line.getByRole("button", { name: "Add tables" }));
  const form = within(await screen.findByRole("dialog", { name: "Add table" }));
  await user.type(form.getByLabelText("Name"), "T2");
  await user.click(form.getByRole("button", { name: "Add table" }));

  expect(await screen.findByText("Every party has a table")).toBeInTheDocument();
  expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(1);
  // Nothing was saved, and nothing of the plan was lost.
  expect(api.calls("POST", "/v1/venues/v1/seating-plan")).toHaveLength(0);
  await waitFor(() => expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved"));
  expect(screen.getByTestId("plan-status")).not.toHaveTextContent("to sort out");
});
