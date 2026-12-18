import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LayoutChanges, LayoutSchedule, PlanCheck, PlanProblem } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks, type MockResponse } from "@/test/mock-api";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { SeatingPlanView } from "./plan-view";
import { SavedPlanDialog } from "./saved-plan-dialog";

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
/** A table that stands somewhere on the floor plan, and so is drawn there. */
const placed = (id: string, seats: number, posX: number, posY: number, extra = false) => ({ ...table(id, seats), posX, posY, rotation: 0, ...(extra ? { layoutOnly: true } : {}) });
const NO_CHANGES: LayoutChanges = { closed: [], extra: [], joins: [], moved: [] };
const layoutsOn = (changes: LayoutChanges, schedules: LayoutSchedule[] = []) => ({
  version: 0, layouts: [], schedules, extraTables: [], choices: [], needTable: [], undo: null,
  on: { layoutId: null, changes, changed: true, reason: "choice", choiceId: null, scheduleId: null, until: null, lastDate: null, by: null, otherwise: null },
});

function setup({
  day = () => [party("lee", "Lee", "19:00", 4, ["T1"]), party("ruiz", "Ruiz", "19:30", 2, ["T2"])],
  left = [],
  problems = () => [],
  suggest,
  apply = { body: { applied: true, changed: [{ id: "lee", version: 2 }], created: [], cancelled: [] } },
  assistant = { body: { models: [{ id: "m", name: "M", documents: true }], defaultModel: "m", maxAttachmentBytes: 1_000_000 } },
  list = { body: { rows: [] } },
  tables = [table("T1", 4), table("T2", 2), table("T3", 4)],
  changes = NO_CHANGES,
  layouts = () => ({ body: layoutsOn(changes) }),
}: {
  /** The layouts as the server tells them at the date and time asked. */
  layouts?: (asked: { date: string | null; time: string | null }) => MockResponse;
  /** The tables of the venue, extra ones flagged. */
  tables?: unknown[];
  /** What the layout on the day changes of the room. */
  changes?: LayoutChanges;
  assistant?: MockResponse;
  list?: MockResponse | (() => MockResponse);
  day?: () => unknown[];
  /** Reservations that are on another day by now, read one by one. */
  left?: ReturnType<typeof party>[];
  problems?: (asked: PlanCheck) => PlanProblem[];
  suggest?: { id: string; tables: string[] }[];
  apply?: MockResponse | (() => MockResponse);
} = {}) {
  const api = mockApi({
    "GET /v1/venues/v1/reservations": () => ({ body: { reservations: day() } }),
    "GET /v1/venues/v1/reservations/search": () => ({ body: { reservations: day() } }),
    ...Object.fromEntries(left.map((one) => [`GET /v1/venues/v1/reservations/${one.id}`, { body: one }])),
    "GET /v1/venues/v1/tables": { body: { tables } },
    "GET /v1/venues/v1/layouts": (req) => {
      const query = new URLSearchParams(req.path.split("?")[1] ?? "");
      return layouts({ date: query.get("date"), time: query.get("time") });
    },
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
          suggestion: asked.mode === "suggest" ? {} : null,
        },
      };
    },
    "POST /v1/venues/v1/seating-plan": apply,
    "GET /v1/venues/v1/assistant/models": assistant,
    "POST /v1/venues/v1/assistant/guest-list": list,
  });
  renderWithApp(
    <>
      <SeatingPlanView venueId="v1" date={DATE} />
      <SavedPlanDialog />
    </>,
  );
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

  it("leaves room under the list for the floating save bar, as tall as the bar", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches("[data-testid=plan-bar]") ? 114 : 0;
    });
    try {
      setup();
      await screen.findByTestId("plan-status");
      expect(screen.getByTestId("plan-bar")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId("plan-content")).toHaveStyle({ paddingBottom: "114px" }));
    } finally {
      height.mockRestore();
    }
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
    expect(await lee.findByRole("button", { name: /^Seat at T3/ })).toBeInTheDocument();
    expect(lee.getByText("Needs a table")).toBeInTheDocument();
    expect(lee.queryByRole("button", { name: /^Move Ruiz to T3 and use T1/ })).toBeNull();
    await user.click(lee.getByRole("button", { name: "Show 2 more ways" }));
    expect(lee.getByRole("button", { name: /^Move Ruiz to T3 and use T1/ })).toBeInTheDocument();
    expect(lee.getByRole("button", { name: /^Change the time to 20:00 and the table to T1/ })).toBeInTheDocument();
    // A party that only needs a table does not hold the plan back: with nothing changed yet, the plan says it needs one.
    expect(status()).toHaveTextContent("1 party needs a table");

    await user.click(lee.getByRole("button", { name: /^Seat at T3/ }));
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
    expect(lee.getByRole("button", { name: /^Move Ruiz to T3(?! and)/ })).toBeInTheDocument();
    const ruiz = await row("ruiz");
    expect(ruiz.getByText("Has a problem")).toBeInTheDocument();
    expect(ruiz.queryByText(/Shares/)).toBeNull();
    expect(status()).toHaveTextContent("1 party to sort out before saving");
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

    await user.click(screen.getByRole("button", { name: /Seating rules/ }));
    await user.selectOptions(screen.getByLabelText("Seat first"), "Most parties");
    await user.click(screen.getByRole("button", { name: "Suggest tables" }));
    await user.click(await screen.findByRole("button", { name: "Use these tables" }));
    expect(asked()[1]?.seatFirst).toBe("most_parties");
    expect(status()).toHaveTextContent("2 changes");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(status()).toHaveTextContent("No changes");
  });

  it("says which booked parties still need a table when the plan is opened for them, and seats them from Suggest tables", async () => {
    const { user } = setup({
      day: () => [party("lee", "Lee", "19:00", 4, ["T1"]), party("ruiz", "Ruiz", "19:30", 2, [])],
      suggest: [{ id: "ruiz", tables: ["T2"] }],
    });
    const ruiz = await row("ruiz");
    // The same words as in the agenda and on the floor, as work to do: the plan has not touched it.
    expect(await ruiz.findByText("Needs a table")).toBeInTheDocument();
    await waitFor(() => expect(status()).toHaveTextContent("1 party needs a table"));

    await user.click(screen.getByRole("button", { name: "Suggest tables" }));
    await user.click(await screen.findByRole("button", { name: "Use these tables" }));
    expect(await ruiz.findByText("T2")).toBeInTheDocument();
    await waitFor(() => expect(status()).toHaveTextContent("1 change not saved"));
    expect(status()).not.toHaveTextContent("needs a table");
  });

  it("applies the plan and forgets the draft", async () => {
    move("lee", ["T3"]);
    const { api, user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    const review = within(screen.getByRole("dialog"));
    expect(review.getByText("1 table change")).toBeInTheDocument();
    expect(review.getByText("No emails will be sent.")).toBeInTheDocument();
    await user.click(review.getByRole("button", { name: "Save changes" }));
    // What was done stays on screen until it is closed, with the way to the day's reservations.
    const saved = within(await screen.findByRole("dialog", { name: /^1 change saved for / }));
    expect(saved.getByText("No emails were sent.")).toBeInTheDocument();
    expect(saved.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    await user.click(saved.getByRole("button", { name: "See the reservations" }));
    expect(window.location.search).toContain("view=agenda");
    expect(window.location.search).toContain(`date=${DATE}`);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/seating-plan")[0]?.body).toMatchObject({
      date: DATE,
      changes: [{ id: "lee", expectedVersion: 1, tables: ["T3"] }],
      create: [],
      cancel: [],
    });
    expect(useSeatingStore.getState().entries[KEY]).toBeUndefined();
  });

  it("says who shares and whether times move even when nobody set them, and keeps what the person chooses for times", async () => {
    const { api, user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("No changes"));
    const line = () => screen.getByRole("button", { name: /Seating rules/ });
    expect(line()).toHaveTextContent("One party per table");
    expect(line()).toHaveTextContent("Times kept");
    await user.click(line());
    expect(screen.getByLabelText("Change arrival times")).toHaveValue("");
    await user.selectOptions(screen.getByLabelText("Change arrival times"), "Only later");
    expect(line()).toHaveTextContent("Only later times");
    const lastRules = () => (api.calls("POST", "/v1/venues/v1/seating-plan/check").at(-1)?.body as PlanCheck | undefined)?.rules;
    await waitFor(() => expect(lastRules()?.otherTimes).toBe("later"));
    await user.selectOptions(screen.getByLabelText("Change arrival times"), "Earlier or later");
    expect(useSeatingStore.getState().entries[KEY]?.plan.rules).toEqual({ otherTimes: "any" });
    await user.selectOptions(screen.getByLabelText("Change arrival times"), "Only when someone asks");
    expect(useSeatingStore.getState().entries[KEY]?.plan.rules).toBeUndefined();
  });

  it("keeps who stays at their table and the seating rules after saving, for the next suggestion", async () => {
    useSeatingStore.getState().edit(KEY, (plan) => ({
      ...plan,
      edits: { lee: { version: 1, tables: ["T3"], pinned: true } },
      rules: { keepApart: [["lee", "ruiz"]], otherTimes: "later" },
    }));
    const { user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await screen.findByRole("dialog", { name: /^1 change saved for / });
    expect(useSeatingStore.getState().entries[KEY]?.plan).toEqual({
      edits: { lee: { version: 2, pinned: true } },
      added: [],
      rules: { keepApart: [["lee", "ruiz"]], otherTimes: "later" },
    });
    expect(useSeatingStore.getState().entries[KEY]?.past).toEqual([]);
    // Nothing is left to save, so what can be taken back is named for what it is.
    expect(screen.getByRole("button", { name: "Clear seating rules", hidden: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard changes", hidden: true })).not.toBeInTheDocument();
  });

  it("discards the changes and the seating rules with one confirmation and closes the plan", async () => {
    window.history.replaceState(null, "", `/?plan=${DATE}`);
    useSeatingStore.getState().edit(KEY, (plan) => ({
      ...plan,
      edits: { lee: { version: 1, tables: ["T3"] } },
      rules: { keepApart: [["lee", "ruiz"]], otherTimes: "later" },
    }));
    const { user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    const dialog = screen.getByRole("dialog", { name: "Discard 1 change?" });
    await user.click(within(dialog).getByRole("button", { name: "Discard changes" }));
    expect(useSeatingStore.getState().entries[KEY]).toBeUndefined();
    expect(new URLSearchParams(window.location.search).get("plan")).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the guests who get an email when their time changes", async () => {
    useSeatingStore.getState().edit(KEY, (plan) => ({ ...plan, edits: { lee: { version: 1, time: "20:00" } } }));
    const { user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByTestId("plan-emails")).toHaveTextContent("1 guest will get an email: Lee");
  });

  it("keeps the plan and says why when the server refuses it", async () => {
    move("lee", ["T3"]);
    const { user } = setup({ apply: { status: 409, body: { code: "table_unavailable", message: "table_unavailable" } } });
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Couldn't save the seating plan. Nothing was changed.")).toBeInTheDocument();
    expect(status()).toHaveTextContent("1 change");
  });

  it("names the party a refused plan is about", async () => {
    move("lee", ["T3"]);
    const { user } = setup({
      apply: { status: 409, body: { code: "table_unavailable", message: "x", details: { party: { id: "lee" } } } },
    });
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Couldn't save the seating plan because of Lee. Nothing was changed.")).toBeInTheDocument();
  });

  it("leaves another day open when the plan of this one is saved late", async () => {
    move("lee", ["T3"]);
    const { user } = setup();
    await waitFor(() => expect(status()).toHaveTextContent("Everything fits"));
    window.history.replaceState(null, "", "/?plan=2031-01-01");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("dialog", { name: /^1 change saved for / })).toBeInTheDocument();
    expect(window.location.search).toBe("?plan=2031-01-01");
  });

  it("keeps a change in view when its reservation moved to another day, until it is dropped", async () => {
    move("sato", ["T3"]);
    const { user } = setup({ left: [{ ...party("sato", "Sato", "20:00", 4, ["T1"], 2), date: shiftIso(DATE, 1) }] });
    await screen.findByText("Sato", { selector: "li *" });
    const sato = await row("sato");
    expect(sato.getByText("This party no longer has a reservation on this day.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await user.click(sato.getByRole("button", { name: "Remove from plan" }));
    expect(document.getElementById("plan-party-sato")).toBeNull();
    expect(useSeatingStore.getState().entries[KEY]?.plan.edits).toEqual({});
    await waitFor(() => expect(status()).toHaveFocus());
  });

  it("never shows the id of a table that was removed", async () => {
    setup({ day: () => [party("lee", "Lee", "19:00", 4, ["tbl_gone"])] });
    expect((await row("lee")).getByText("a removed table")).toBeInTheDocument();
  });

  it("says when a suggestion was not used because the plan changed under it", async () => {
    const { user } = setup({ suggest: [{ id: "lee", tables: ["T3"] }] });
    await user.click(await screen.findByRole("button", { name: "Suggest tables" }));
    const use = await screen.findByRole("button", { name: "Use these tables" });
    act(() => move("ruiz", ["T1"]));
    await user.click(use);
    expect(await screen.findByText(/Your plan changed while the suggestion was open/)).toBeInTheDocument();
    expect(useSeatingStore.getState().entries[KEY]?.plan.edits.lee).toBeUndefined();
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
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(status()).toHaveTextContent("May not be saved"));
    expect(screen.getByRole("button", { name: "Add party" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByRole("dialog", { name: /^1 change saved for / })).toBeInTheDocument();
    const [first, second] = api.calls("POST", "/v1/venues/v1/seating-plan");
    expect(second?.body).toEqual(first?.body);
    expect(second?.headers["Idempotency-Key"]).toBe(first?.headers["Idempotency-Key"]);
  });

  it("asks whose version counts when a colleague changed a party of the plan", async () => {
    move("lee", ["T3"]);
    const { user } = setup({ day: () => [party("lee", "Lee", "19:00", 3, ["T1"], 2)] });
    const lee = await row("lee");
    expect(lee.getByText("This reservation changed while you were planning.")).toBeInTheDocument();
    await user.click(lee.getByRole("button", { name: "Keep my change" }));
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
    expect(screen.getByText("Sato", { selector: "[id^=plan-party-] *" })).toBeInTheDocument();
    expect(api.writes().every((call) => call.path.endsWith("/check"))).toBe(true);
  });

  describe("Add a list", () => {
    const line = (name: string, guests: number | null, time: string | null, more: object = {}) => ({
      asWritten: `${name} as written`,
      name,
      guests,
      time,
      ...more,
    });
    async function paste(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole("button", { name: "Add a list" }));
      await user.type(await screen.findByLabelText("Or paste the list"), "Sato 2 20h");
      await user.click(screen.getByRole("button", { name: "Read the list" }));
    }

    it("adds what a person checked, as one step, and writes nothing", async () => {
      const { api, user } = setup({
        list: {
          body: {
            rows: [
              line("Sato", 2, "20:00", { tableNames: ["t3"], unsure: ["guests"] }),
              line("Okafor", null, "20:00", { tableNames: ["T9"] }),
              line("Lee", 4, "19:00"),
            ],
            skipped: ["SATURDAY"],
          },
        },
      });
      await paste(user);
      const check = within(await screen.findByRole("dialog", { name: /^Check the list for / }));
      expect(api.calls("POST", "/v1/venues/v1/assistant/guest-list")[0]?.body).toEqual({
        model: "m",
        files: [{ type: "file", mediaType: "text/plain", filename: "list.txt", url: `data:text/plain;base64,${btoa("Sato 2 20h")}` }],
      });
      // Lee is booked at that time already, so that line starts unticked.
      expect(check.getByText("Already on this day. Tick it to add it again.")).toBeInTheDocument();
      expect(check.getByText("Hard to read: Guests")).toBeInTheDocument();
      expect(check.getByText("You have no table called T9.")).toBeInTheDocument();
      await user.click(check.getByRole("button", { name: "Add 2 parties to the plan" }));
      expect(check.getByText("Enter the number of guests.")).toBeInTheDocument();
      expect(status()).toHaveTextContent("No changes");

      const guests = check.getAllByLabelText("Guests")[1] as HTMLElement;
      expect(guests).toHaveFocus();
      await user.type(guests, "5");
      await user.click(check.getByRole("button", { name: "Add 2 parties to the plan" }));
      const { plan, past } = useSeatingStore.getState().entries[KEY] ?? {};
      // A table the list names was somebody's choice, so it is kept.
      expect(plan?.added).toMatchObject([
        { name: "Sato", partySize: 2, time: "20:00", tables: ["T3"], pinned: true },
        { name: "Okafor", partySize: 5, tables: [] },
      ]);
      expect(past).toHaveLength(1);
      expect(api.calls("POST", "/v1/venues/v1/seating-plan")).toHaveLength(0);
    });

    it("adds nothing on Enter in a field", async () => {
      const { user } = setup({ list: { body: { rows: [line("Sato", 2, "20:00")] } } });
      await paste(user);
      const check = within(await screen.findByRole("dialog", { name: /^Check the list for / }));
      await user.type(check.getByLabelText("Name"), "{Enter}");
      expect(screen.getByRole("dialog", { name: /^Check the list for / })).toBeInTheDocument();
      expect(useSeatingStore.getState().entries[KEY]).toBeUndefined();
    });

    it("says first when the list is for another day, and can plan that one", async () => {
      const other = shiftIso(DATE, 1);
      const { user } = setup({ list: { body: { rows: [line("Sato", 2, "20:00")], date: other } } });
      await paste(user);
      await user.click(await screen.findByRole("button", { name: "Plan that day instead" }));
      expect(window.location.search).toBe(`?plan=${other}`);
      expect(useSeatingStore.getState().list?.key).toBe(planKey("v1", other));
    });

    it("keeps the text when it could not be read, and offers to add by hand", async () => {
      const { api, user } = setup({ list: { status: 400, body: { code: "assistant_list_unreadable", message: "x" } } });
      await paste(user);
      expect(await screen.findByText("Couldn't read this list")).toBeInTheDocument();
      expect(screen.getByLabelText("Or paste the list")).toHaveValue("Sato 2 20h");
      expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
      await user.click(screen.getByRole("button", { name: "Add parties one by one" }));
      expect(screen.getByRole("dialog", { name: "Add party" })).toBeInTheDocument();
      // Going on by hand does not send the list again.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(api.calls("POST", "/v1/venues/v1/assistant/guest-list")).toHaveLength(1);
    });

    it("says why when the assistant is off", async () => {
      const { user } = setup({ assistant: { status: 503, body: { code: "assistant_unavailable", message: "x" } } });
      await user.click(await screen.findByRole("button", { name: "Add a list" }));
      expect(await screen.findByText("Lists can't be read right now")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Read the list" })).toBeNull();
      expect(screen.getByRole("button", { name: "Add parties one by one" })).toBeInTheDocument();
    });
  });

  describe("with a table the floor layout does not offer", () => {
    const closed: PlanProblem = {
      kind: "table_unavailable",
      parties: [{ id: "lee" }],
      tables: ["T1"],
      reason: "closed",
      until: "23:30",
      fixes: [{ kind: "table", edits: [{ id: "lee", tables: ["T3"] }] }],
    };
    const day = () => [{ ...party("lee", "Lee", "19:00", 4, ["T1"]), zone: "Terrace" }, party("ruiz", "Ruiz", "19:30", 2, ["T2"])];

    it("says why, and that the way out is not in the area the party asked for", async () => {
      setup({ day, problems: () => [closed] });
      const lee = await row("lee");
      expect(await lee.findByText("T1 is closed until 23:30.")).toBeInTheDocument();
      expect(lee.getByRole("button", { name: /^Move to T3 \(asked for Terrace\)/ })).toBeInTheDocument();
    });

    it("does not keep the rest of the plan from being saved while the plan has not touched that party", async () => {
      setup({ day, problems: () => [closed] });
      await row("lee");
      act(() => move("ruiz", ["T3"]));
      await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled());
      expect(status()).toHaveTextContent("1 party needs a new table");
      act(() => move("lee", ["T1", "T2"]));
      await waitFor(() => expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled());
    });
  });

  describe("Schedule and room", () => {
    const slider = () => screen.getByRole("slider", { name: "Time" });
    const tableNode = (id: string) => document.querySelector(`[data-node="table:${id}"]`) as HTMLElement;
    const block = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}, `) });
    /** The times of the day the plan asked which layout is on. Layouts asked without a time are those on now. */
    const askedAt = (api: ReturnType<typeof mockApi>) => api.calls("GET", "/v1/venues/v1/layouts").flatMap((req) => req.path.split("time=")[1] ?? []);
    const scheduleLine = (id: string) => document.querySelector(`[data-plan-table="${id}"]`) as HTMLElement;

    it("opens at the busiest time, and the room follows the time", async () => {
      setup();
      await screen.findByTestId("plan-status");
      // Lee is at T1 from 19:00 to 21:00 and Ruiz at T2 from 19:30 to 21:30: both are there at 19:30.
      expect(slider()).toHaveValue(String(19 * 60 + 30));
      expect(screen.getByRole("button", { name: /^T1: Lee, 4 guests/ })).toBeInTheDocument();
      fireEvent.change(slider(), { target: { value: String(21 * 60) } });
      expect(screen.queryByRole("button", { name: /^T1: Lee/ })).not.toBeInTheDocument();
      expect(tableNode("T1")).toHaveTextContent("T1");
      expect(screen.getByRole("button", { name: /^T2: Ruiz, 2 guests/ })).toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Guests over the day" })).toHaveTextContent("2 guests at tables · 2 of 3 tables free");
    });

    it("picks a party out in both views, brings the time to its arrival, and opens it on a second tap", async () => {
      const { user } = setup();
      await screen.findByTestId("plan-status");
      fireEvent.change(slider(), { target: { value: String(21 * 60 + 15) } });
      await user.click(block("Lee"));
      expect(block("Lee")).toHaveAttribute("aria-pressed", "true");
      expect(slider()).toHaveValue(String(19 * 60));
      expect(tableNode("T1")).toHaveAttribute("data-highlighted");
      expect(tableNode("T2")).not.toHaveAttribute("data-highlighted");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.click(block("Lee"));
      expect(within(await screen.findByRole("dialog")).getByRole("heading", { name: "Lee" })).toBeInTheDocument();
    });

    it("points a tapped table out in the schedule and picks out its party, which a second tap opens", async () => {
      const { user } = setup();
      await screen.findByTestId("plan-status");
      await user.click(screen.getByRole("button", { name: /^T2: Ruiz/ }));
      expect(scheduleLine("T2")).toHaveAttribute("data-pointed");
      expect(block("Ruiz")).toHaveAttribute("aria-pressed", "true");
      await user.click(tableNode("T3"));
      expect(scheduleLine("T3")).toHaveAttribute("data-pointed");
      expect(scheduleLine("T2")).not.toHaveAttribute("data-pointed");
      expect(block("Ruiz")).toHaveAttribute("aria-pressed", "false");
      await user.click(screen.getByRole("button", { name: /^T2: Ruiz/ }));
      tableNode("T2").focus();
      await user.keyboard("{Enter}");
      expect(within(await screen.findByRole("dialog")).getByRole("heading", { name: "Ruiz" })).toBeInTheDocument();
    });

    it("draws the room of the day's layout: a closed table is gone and the extra one that stands where it stood is there", async () => {
      // 53 is closed on this day and 53.1 stands exactly where it stood: with both, the room fell back to a grid.
      setup({
        day: () => [party("lee", "Lee", "19:00", 4, ["T1"])],
        tables: [placed("T1", 4, 0, 0), placed("53", 4, 200, 0), placed("53.1", 2, 200, 0, true), placed("53.2", 2, 300, 0, true)],
        changes: { closed: ["53"], extra: ["53.1", "53.2"], joins: [], moved: [] },
      });
      await screen.findByTestId("plan-status");
      expect(tableNode("T1")).toBeInTheDocument();
      expect(tableNode("53")).toBeNull();
      expect(tableNode("53.1")).toHaveTextContent("53.1");
      expect(tableNode("53.2")).toHaveTextContent("53.2");
      expect(scheduleLine("53")).toBeNull();
      expect(scheduleLine("53.1")).not.toBeNull();
      // Where the floor plan has them, not the grid of a room whose tables share a place.
      // Where the floor plan has them (100 apart, the same row), not the grid a room whose tables share a place falls back to.
      const left = (id: string) => Number.parseFloat(tableNode(id).style.left);
      expect(left("53.2") - left("53.1")).toBe(100);
      expect(tableNode("53.2").style.top).toBe(tableNode("53.1").style.top);
      expect(left("53.1") - left("T1")).toBe(200);
    });

    it("lists a party at a table the layout closes among those without a table", async () => {
      setup({
        day: () => [party("lee", "Lee", "19:00", 4, ["T1"])],
        tables: [placed("T1", 4, 0, 0), placed("T2", 2, 100, 0)],
        changes: { closed: ["T1"], extra: [], joins: [], moved: [] },
      });
      await screen.findByTestId("plan-status");
      expect(tableNode("T1")).toBeNull();
      const waiting = screen.getByRole("heading", { name: /^Waiting for a table at / }).closest("section") as HTMLElement;
      expect(within(waiting).getByRole("button", { name: /Lee/ })).toBeInTheDocument();
    });

    describe("on a day whose layout changes at eight", () => {
      // From 20:00 to 23:00 a schedule closes T1, puts the extra table X out and moves T2.
      const late = { id: "late", layoutId: "terrace", from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], start: "20:00", end: "23:00" };
      const LATE: LayoutChanges = { closed: ["T1"], extra: ["X"], joins: [], moved: [{ id: "T2", x: 100, y: 100, rotation: 0 }] };
      const lateDay = () =>
        setup({
          // Ito sits at the extra table once it is out: before then it is not in the room.
          day: () => [
            party("lee", "Lee", "18:00", 4, ["T1"]),
            party("kim", "Kim", "18:30", 2, ["T2"]),
            party("ruiz", "Ruiz", "20:30", 2, ["T1"]),
            party("ito", "Ito", "21:30", 2, ["X"]),
          ],
          tables: [placed("T1", 4, 0, 0), placed("T2", 2, 100, 0), placed("X", 2, 200, 0, true)],
          layouts: ({ time }) => ({ body: layoutsOn(time !== null && time >= "20:00" && time < "23:00" ? LATE : NO_CHANGES, [late]) }),
        });
      const top = (id: string) => Number.parseFloat(tableNode(id).style.top);

      it("draws the room as the layout makes it at the time shown, and again once the time passes the change", async () => {
        const { api } = lateDay();
        await screen.findByTestId("plan-status");
        fireEvent.change(slider(), { target: { value: String(19 * 60) } });
        expect(screen.getByRole("button", { name: /^T1: Lee/ })).toBeInTheDocument();
        expect(tableNode("X")).toBeNull();
        expect(top("T2")).toBe(top("T1"));
        expect(screen.getByRole("region", { name: "Guests over the day" })).toHaveTextContent("0 of 2 tables free");

        fireEvent.change(slider(), { target: { value: String(20 * 60 + 30) } });
        expect(tableNode("T1")).toBeNull();
        expect(tableNode("X")).toHaveTextContent("X");
        expect(top("T2") - top("X")).toBe(100);
        expect(screen.getByRole("region", { name: "Guests over the day" })).toHaveTextContent("2 of 2 tables free");
        // Asked at the opening, then from each time the layout can change: where the schedule begins and ends.
        expect(askedAt(api)).toEqual(["18:00", "20:00", "23:00"]);
      });

      it("has a line for every table in the room at some time, and a party whose table is closed at its time waits for one", async () => {
        lateDay();
        await screen.findByTestId("plan-status");
        expect(["T1", "T2", "X"].map((id) => scheduleLine(id) !== null)).toEqual([true, true, true]);
        expect(within(scheduleLine("T1")).getByRole("button", { name: /^Lee, / })).toBeInTheDocument();
        expect(within(scheduleLine("T1")).queryByRole("button", { name: /^Ruiz, / })).not.toBeInTheDocument();
        expect(within(scheduleLine("")).getByRole("button", { name: /^Ruiz, / })).toBeInTheDocument();
        fireEvent.change(slider(), { target: { value: String(20 * 60 + 30) } });
        const waiting = screen.getByRole("heading", { name: /^Waiting for a table at / }).closest("section") as HTMLElement;
        expect(within(waiting).getByRole("button", { name: /Ruiz/ })).toBeInTheDocument();
      });
    });

    it("asks once which layout is on when nothing can change it inside the day", async () => {
      const { api } = setup();
      await screen.findByTestId("plan-status");
      expect(askedAt(api)).toEqual(["18:00"]);
    });

    it("says how many more need a table at other times than the one shown, with a way to the next", async () => {
      const { user } = setup({
        day: () => [party("lee", "Lee", "19:00", 4, ["T1"]), party("ruiz", "Ruiz", "19:30", 2, []), party("ito", "Ito", "21:30", 2, []), party("abe", "Abe", "22:00", 2, [])],
      });
      await screen.findByTestId("plan-status");
      fireEvent.change(slider(), { target: { value: String(19 * 60 + 30) } });
      const waiting = screen.getByRole("heading", { name: "Waiting for a table at 19:30" }).closest("section") as HTMLElement;
      expect(within(waiting).getAllByRole("button")).toHaveLength(1);
      expect(screen.getByText("2 more parties need a table at other times.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Go to 21:30" }));
      expect(slider()).toHaveValue(String(21 * 60 + 30));
      expect(within(screen.getByRole("heading", { name: "Waiting for a table at 21:30" }).closest("section") as HTMLElement).getByRole("button", { name: /Ito/ })).toBeInTheDocument();
    });

    it("lists a party without a table beside the room", async () => {
      setup({ day: () => [party("lee", "Lee", "19:00", 4, ["T1"]), party("ruiz", "Ruiz", "19:30", 2, [])] });
      await screen.findByTestId("plan-status");
      const waiting = screen.getByRole("heading", { name: /^Waiting for a table at / }).closest("section") as HTMLElement;
      expect(within(waiting).getByRole("button", { name: /Ruiz/ })).toBeInTheDocument();
    });
  });
});
