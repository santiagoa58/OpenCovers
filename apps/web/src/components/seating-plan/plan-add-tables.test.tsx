import { cleanup, screen, waitFor, within } from "@testing-library/react";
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

const closing = { closed: ["T2"], extra: [], joins: [], moved: [] };
const layoutsView = (closed: string[] = []) => ({
  version: 0, layouts: closed.length ? [{ id: "rain", name: "Rain", changes: closing }] : [], schedules: [], extraTables: [], choices: [], needTable: [], undo: null,
  on: { layoutId: closed.length ? "rain" : null, changes: { closed, extra: [], joins: [], moved: [] }, changed: false, reason: "normal", choiceId: null, scheduleId: null, until: null, lastDate: null, by: null, otherwise: null },
});

/** A room of one table: the first party of the list gets it, the second only once another table is added. */
function setup(closedT2 = false) {
  let reopened = false;
  const tables = [table("T1", 4), ...(closedT2 ? [table("T2", 2)] : [])];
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
    "GET /v1/venues/v1/layouts": () => ({ body: layoutsView(closedT2 && !reopened ? ["T2"] : []) }),
    "PUT /v1/venues/v1/layouts": () => {
      reopened = true;
      return { body: layoutsView() };
    },
    "POST /v1/venues/v1/layouts/choices": (req) => {
      const body = req.body as { extraTables: ReturnType<typeof table>[] };
      reopened = true;
      tables.push(...body.extraTables.map((one) => ({ ...one, layoutOnly: true })));
      return { body: layoutsView() };
    },
    "GET /v1/venues/v1/services": { body: { services: [{ name: "Dinner", days: [1, 2, 3, 4, 5, 6, 7], openStart: "18:00", openEnd: "22:00" }] } },
    "GET /v1/venues/v1/config": { body: { notificationsEnabled: false, resendConfigured: false, slotIntervalMinutes: 15 } },
    "GET /v1/venues/v1/availability": { body: { availability: {} } },
    "POST /v1/venues/v1/seating-plan/check": (req) => {
      const asked = req.body as PlanCheck;
      const free = tables.filter((one) => !(closedT2 && one.id === "T2" && !reopened)).map((one) => one.id);
      const added = asked.parties.flatMap((party) => ("clientId" in party ? [party] : []));
      // With visits of an hour, both fit at T1, one after the other.
      const short = added.every((party) => (party.durationMinutes ?? 120) <= 60);
      const parties = added.map((party, index) => {
        const given = asked.mode === "suggest" && (short || free[index]) ? [free[index] ?? "T1"] : (party.tables ?? []);
        const moved = given.join() !== (party.tables ?? []).join();
        return { clientId: party.clientId, time: party.time, partySize: party.partySize, durationMinutes: 120, tables: given, moved, overbooking: null };
      });
      const waiting = parties.filter((party) => party.tables.length === 0);
      return {
        body: {
          parties: asked.mode === "suggest" ? parties : [],
          problems: waiting.map((party) => ({ kind: "no_table", parties: [{ clientId: party.clientId }], fixes: [] })),
          summary: { parties: parties.length, guests: 6, busiest: null },
          suggestion: asked.mode === "suggest" ? { shorterVisits: waiting.length ? { minutes: 60, shortened: 2, unseated: 0 } : null } : null,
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

it("seats the list at once, and keeps a table in the room from the plan without losing what is not saved", async () => {
  const { api, user } = setup();
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  const check = within(await screen.findByRole("dialog", { name: /^Check the list for / }));
  await user.click(check.getByRole("button", { name: "Add 2 parties to the plan" }));

  // The tables are given at once, and what is left is said in one line with the ways out.
  const done = await screen.findByText("1 party has no table yet");
  const line = within(done.closest("[role=status], [role=alert], div") as HTMLElement);
  expect(screen.getByText("1 party got a table of its own. Nobody's time or visit changed.")).toBeInTheDocument();
  expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved");

  await user.click(line.getByRole("button", { name: "Add tables" }));
  const form = within(await screen.findByRole("dialog", { name: "Add table" }));
  await user.click(form.getByRole("radio", { name: "Keep these tables" }));
  await user.type(form.getByLabelText("Name"), "T2");
  await user.click(form.getByRole("button", { name: "Add table" }));

  expect(await screen.findByText("Every party has a table")).toBeInTheDocument();
  expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(1);
  // Nothing was saved, and nothing of the plan was lost.
  expect(api.calls("POST", "/v1/venues/v1/seating-plan")).toHaveLength(0);
  await waitFor(() => expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved"));
  expect(screen.getByTestId("plan-status")).not.toHaveTextContent("to sort out");
});

it("offers the ways out again when tables are asked for later and nobody more can be seated", async () => {
  const first = setup();
  await first.user.click(await screen.findByRole("button", { name: "Add a list" }));
  await first.user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await first.user.click(screen.getByRole("button", { name: "Read the list" }));
  await first.user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await screen.findByText("1 party has no table yet");
  // The plan is opened again later: the line about the list is gone, the unsaved work is not.
  cleanup();
  const { user } = setup();
  await user.click(await screen.findByRole("button", { name: "Suggest tables" }));

  // Nothing to move: no dialog that only closes, but who is left and the ways out, in the plan.
  const done = await screen.findByText("1 party has no table yet");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  const line = within(done.closest("[role=status], [role=alert], div") as HTMLElement);
  expect(line.getByRole("button", { name: "Add tables" })).toBeInTheDocument();
  expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved");
});

it("takes back a list and the tables it was given in one Undo", async () => {
  const { user } = setup();
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  await user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await screen.findByText("1 party has no table yet");
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByTestId("plan-status")).toHaveTextContent("No changes");
  expect(screen.queryByText("1 party has no table yet")).not.toBeInTheDocument();
});

it("says the parties got their tables with the shorter visits, not that no visit changed", async () => {
  const { user } = setup();
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  await user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await user.click(await screen.findByRole("button", { name: "Use 1 h visits" }));

  expect(await screen.findByText("Every party has a table")).toBeInTheDocument();
  expect(screen.getByText("1 party got a table with 1 h visits.")).toBeInTheDocument();
  expect(screen.queryByText(/Nobody's time or visit changed/)).not.toBeInTheDocument();
  // One Undo takes back the visits and the table they made room for.
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findAllByText("Visit 2 h")).toHaveLength(2);
  expect(screen.queryByText("Visit 1 h")).not.toBeInTheDocument();
});

/** The plan of one day with a table that does not fit: what the form of "Add tables" sends, and where. */
async function openTableForm() {
  const { api, user } = setup();
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  await user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await user.click(await screen.findByRole("button", { name: "Add tables" }));
  return { api, user, form: within(await screen.findByRole("dialog", { name: "Add table" })) };
}

it("offers only that day first, and keeps nothing in the normal room unless asked", async () => {
  const { api, user, form } = await openTableForm();
  expect(form.getByRole("radio", { name: /^Only on / })).toBeChecked();
  await user.type(form.getByLabelText("Name"), "T2");
  await user.click(form.getByRole("button", { name: "Add table" }));

  // A choice for that date, with the table put out by it: the normal room is not written.
  await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/layouts/choices")).toHaveLength(1));
  const choice = api.calls("POST", "/v1/venues/v1/layouts/choices")[0]?.body as { when: { date: string }; changes: { extra: string[] }; extraTables: { id: string }[] };
  expect(choice.when).toEqual({ date: DATE });
  expect(choice.changes.extra).toEqual(["t2"]);
  expect(choice.extraTables.map((one) => one.id)).toEqual(["t2"]);
  expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(0);
  // The plan keeps its unsaved work.
  await waitFor(() => expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved"));
});

it("keeps the tables in the normal room when that is chosen", async () => {
  const { api, user, form } = await openTableForm();
  await user.click(form.getByRole("radio", { name: "Keep these tables" }));
  await user.type(form.getByLabelText("Name"), "T2");
  await user.click(form.getByRole("button", { name: "Add table" }));
  await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(1));
  expect(api.calls("POST", "/v1/venues/v1/layouts/choices")).toHaveLength(0);
  await waitFor(() => expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved"));
});

it("reopens a table the layout closes, only on that day by default, and seats the parties again", async () => {
  const { api, user } = setup(true);
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  await user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await user.click(await screen.findByRole("button", { name: "Change a table" }));
  const form = within(await screen.findByRole("dialog", { name: "Change a table" }));
  // The table the layout closes comes first, and the day is the choice.
  expect(form.getByRole("button", { name: "Reopen T2" })).toBeInTheDocument();
  expect(form.getByRole("radio", { name: /^Only on / })).toBeChecked();
  await user.click(form.getByRole("button", { name: "Reopen T2" }));
  await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/layouts/choices")).toHaveLength(1));
  const choice = api.calls("POST", "/v1/venues/v1/layouts/choices")[0]?.body as { changes: { closed: string[] }; when: { date: string } };
  expect(choice.changes.closed).toEqual([]);
  expect(choice.when).toEqual({ date: DATE });
  await waitFor(() => expect(screen.getByTestId("plan-status")).toHaveTextContent("2 changes not saved"));
});

it("can open the table in the layout for good, when a kept layout closes it", async () => {
  const { api, user } = setup(true);
  await user.click(await screen.findByRole("button", { name: "Add a list" }));
  await user.type(await screen.findByLabelText("Or paste the list"), "Sato 4 20h, Okafor 2 20h");
  await user.click(screen.getByRole("button", { name: "Read the list" }));
  await user.click(within(await screen.findByRole("dialog", { name: /^Check the list for / })).getByRole("button", { name: "Add 2 parties to the plan" }));
  await user.click(await screen.findByRole("button", { name: "Change a table" }));
  const form = within(await screen.findByRole("dialog", { name: "Change a table" }));
  await user.click(form.getByRole("radio", { name: "Keep it open" }));
  await user.click(form.getByRole("button", { name: "Reopen T2" }));
  await waitFor(() => expect(api.calls("PUT", "/v1/venues/v1/layouts")).toHaveLength(1));
  const saved = api.calls("PUT", "/v1/venues/v1/layouts")[0]?.body as { layouts: { changes: { closed: string[] } }[] };
  expect(saved.layouts[0]?.changes.closed).toEqual([]);
  expect(api.calls("POST", "/v1/venues/v1/layouts/choices")).toHaveLength(0);
});
