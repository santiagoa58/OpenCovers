import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NavigationProvider } from "@/components/layout/navigation";
import type { Layouts, Role } from "@/lib/api";
import { venueMoment } from "@/lib/date";
import { NO_CHANGES } from "@/lib/layouts";
import { mockApi, type MockResponse, type RecordedRequest, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { LayoutBar } from "./layout-bar";
import { LayoutList } from "./layout-list";
import { NeedTableNotice } from "./need-table";

const table = (id: string, posX = 0) => ({ id, name: id.toUpperCase(), seats: 2, zone: "Terrace", shape: "round", posX, posY: 0, rotation: 0 });
const TABLES = [table("t1"), table("t2", 100), table("t3", 200)];
const RAIN = { id: "rain", name: "Rain", changes: { ...NO_CHANGES, closed: ["t1", "t2"] } };
const NORMAL: Layouts["on"] = { layoutId: null, changes: NO_CHANGES, changed: false, reason: "normal", choiceId: null, scheduleId: null, until: null, lastDate: null, by: null, otherwise: null };
const VIEW: Layouts = { version: 3, layouts: [RAIN], schedules: [], extraTables: [], choices: [], on: NORMAL, needTable: [], undo: null };
const PARTY = { id: "r1", time: "20:00", guestName: "Ana", partySize: 2, tables: ["t1"] };

const PUT = "PUT /v1/venues/v1/layouts";
const CHOOSE = "POST /v1/venues/v1/layouts/choices";

type Handler = MockResponse | ((req: RecordedRequest) => MockResponse);

function open(ui: React.ReactElement, { role = "write" as Role, routes = {} as Record<string, Handler>, view = VIEW } = {}) {
  const api = mockApi({
    "GET /v1/venues/v1/layouts": { body: view },
    "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
    "GET /v1/venues/v1/floor-items": { body: { items: [] } },
    ...routes,
  });
  const goTo = vi.fn();
  renderWithApp(<NavigationProvider value={{ goTo, role }}>{ui}</NavigationProvider>);
  return { api, goTo, user: userEvent.setup() };
}

const until = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const real = (api: ReturnType<typeof mockApi>) => api.writes().filter((req) => !(req.body as { dryRun?: boolean } | undefined)?.dryRun);

afterEach(() => resetApiMocks());

describe("choosing a layout", () => {
  it("says who needs a table before it is on, then what is on, with Undo", async () => {
    const on = { ...VIEW, version: 4, on: { ...NORMAL, layoutId: "rain", reason: "choice" as const, choiceId: "c1", by: "Sam", until: until(2) }, needTable: [{ date: "2026-12-16", parties: [PARTY] }] };
    const { api, user } = open(<LayoutBar venueId="v1" view={VIEW} />, {
      routes: { [CHOOSE]: { body: on }, "POST /v1/venues/v1/layouts/undo": { body: { ...VIEW, version: 5 } } },
    });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Rain/ }));
    expect(await screen.findByText("1 party needs a new table")).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(real(api)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Use Rain" }));
    expect(await screen.findByText(/^Rain is on until /)).toBeInTheDocument();
    expect(real(api)[0].body).toEqual({ expectedVersion: 3, layoutId: "rain", when: { now: true, until: "today" } });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/layouts/undo")[0].body).toEqual({ expectedVersion: 4 }));
    expect(await screen.findByText("Undone. Normal is on.")).toBeInTheDocument();
  });

  it("says who changed the layouts meanwhile, and keeps the choice", async () => {
    const { user } = open(<LayoutBar venueId="v1" view={VIEW} />, {
      routes: {
        [CHOOSE]: (req) => ((req.body as { dryRun?: boolean }).dryRun ? { body: VIEW } : { status: 409, body: { code: "layouts_changed", message: "x", details: { by: "Sam" } } }),
      },
    });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Rain/ }));
    await user.click(await screen.findByRole("button", { name: "Use Rain" }));
    expect(await screen.findByText(/Sam just changed the layouts/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use Rain" })).toBeEnabled();
  });

  it("ends the choice that is on, with nothing more to ask, to go back to what would be on anyway", async () => {
    const choice = { id: "c1", layoutId: "rain", changes: null, startsAt: until(-1), endsAt: until(2), by: "Sam", date: "2026-12-16", allDay: false };
    const view = { ...VIEW, choices: [choice], on: { ...NORMAL, layoutId: "rain", reason: "choice" as const, choiceId: "c1", by: "Sam", until: choice.endsAt, otherwise: { layoutId: null, changed: false } } };
    const { api, user } = open(<LayoutBar venueId="v1" view={view} />, { routes: { "DELETE /v1/venues/v1/layouts/choices/c1": { body: { ...VIEW, version: 4 } } } });
    expect(screen.getByText(/set by Sam/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Layout: Rain" }));
    await user.click(screen.getByRole("button", { name: /^Normal/ }));
    expect(await screen.findByText("Normal is on.")).toBeInTheDocument();
    expect(real(api)).toHaveLength(1);
  });

  it("plans a layout for the day on the screen", async () => {
    const { api, user } = open(<LayoutBar venueId="v1" view={VIEW} at={{ date: "2030-06-01", time: "20:00" }} />, { routes: { [CHOOSE]: { body: VIEW } } });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Rain/ }));
    await user.click(screen.getByRole("radio", { name: "Some hours" }));
    await user.click(screen.getByRole("button", { name: "Use Rain" }));
    expect(await screen.findByText(/^Planned for .*: Rain\.$/)).toBeInTheDocument();
    expect(real(api)[0].body).toMatchObject({ when: { date: "2030-06-01", start: "18:00", end: "23:00" } });
  });

  it("says which earlier plan a new one takes the place of", async () => {
    const before = { id: "c1", layoutId: "rain", changes: null, startsAt: "2030-06-01T16:00:00Z", endsAt: "2030-06-01T20:00:00Z", by: "Sam", date: "2030-06-01", allDay: true };
    const { user } = open(<LayoutBar venueId="v1" view={{ ...VIEW, choices: [before] }} at={{ date: "2030-06-01", time: "20:00" }} />, { routes: { [CHOOSE]: { body: VIEW } } });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Normal/ }));
    expect(await screen.findByText(/^This takes the place of Rain \(/)).toBeInTheDocument();
  });

  describe("with table changes on for the day on the screen", () => {
    const planned = { id: "c1", layoutId: null, changes: { ...NO_CHANGES, closed: ["t1"] }, startsAt: "2030-06-01T16:00:00Z", endsAt: "2030-06-01T19:00:00Z", by: "Sam", date: "2030-06-01", allDay: false };
    const changed = { ...VIEW, choices: [planned], on: { ...NORMAL, changes: planned.changes, changed: true, reason: "choice" as const, choiceId: "c1", by: "Sam", until: planned.endsAt } };
    // Whatever is chosen for that day takes the place of the changes: they are gone, and a new choice is there.
    const after = { ...changed, choices: [{ ...planned, id: "c2" }] };
    const openChanged = () => open(<LayoutBar venueId="v1" view={changed} at={{ date: "2030-06-01", time: "17:00" }} />, { view: changed, routes: { [CHOOSE]: { body: after } } });

    it("shows them as what is on, with the ways to edit them and to keep them as a layout", async () => {
      const { user } = openChanged();
      await user.click(screen.getByRole("button", { name: "Layout: Normal with table changes" }));
      const on = (await screen.findByText(/^On Sat, Jun 1/)).closest("li") as HTMLElement;
      expect(within(on).getByText("Normal with table changes")).toBeInTheDocument();
      expect(within(on).getByText("1 table closed")).toBeInTheDocument();
      expect(within(on).getByRole("button", { name: /^Edit these changes/ })).toBeInTheDocument();
      expect(within(on).getByRole("button", { name: "Save these changes as a layout" })).toBeInTheDocument();
      // One way to change the tables of that day, not two; and the changes are not listed again as coming up.
      expect(screen.queryByRole("button", { name: /^Change tables just for/ })).not.toBeInTheDocument();
      expect(screen.queryByText("Coming up")).not.toBeInTheDocument();
    });

    it("removes them in one tap", async () => {
      const { api, user } = open(<LayoutBar venueId="v1" view={changed} at={{ date: "2030-06-01", time: "17:00" }} />, {
        view: changed,
        routes: { "DELETE /v1/venues/v1/layouts/choices/c1": { body: { ...VIEW, version: 4 } } },
      });
      await user.click(screen.getByRole("button", { name: "Layout: Normal with table changes" }));
      await user.click(await screen.findByRole("button", { name: "Remove these changes" }));
      expect(await screen.findByText(/^Normal with table changes won't be used on /)).toBeInTheDocument();
      expect(real(api)).toHaveLength(1);
    });

    it("edits them for the hours they already have, and does not say they take their own place", async () => {
      const { api, user } = openChanged();
      await user.click(screen.getByRole("button", { name: "Layout: Normal with table changes" }));
      await user.click(await screen.findByRole("button", { name: /^Edit these changes/ }));
      expect(await screen.findByRole("button", { name: "T1, 2 seats, closed" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "T3, 2 seats" }));
      await user.click(screen.getByRole("button", { name: "Close" }));
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(await screen.findByRole("radio", { name: "Some hours" })).toBeChecked();
      expect(await screen.findByText("Everyone keeps their table.")).toBeInTheDocument();
      expect(screen.queryByText(/takes the place of/)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Use these changes" }));
      await waitFor(() => expect(real(api)).toHaveLength(1));
      const hours = { start: venueMoment(planned.startsAt).time, end: venueMoment(planned.endsAt).time };
      expect(real(api)[0].body).toMatchObject({ layoutId: null, changes: { closed: ["t1", "t3"] }, when: { date: "2030-06-01", ...hours } });
    });

    it("still says so when another layout takes their place", async () => {
      const { user } = openChanged();
      await user.click(screen.getByRole("button", { name: "Layout: Normal with table changes" }));
      await user.click(await screen.findByRole("button", { name: /^Rain/ }));
      expect(await screen.findByText(/^This takes the place of Normal with table changes \(/)).toBeInTheDocument();
    });
  });

  it("counts only the parties that this change leaves without a table", async () => {
    const waiting = [{ date: "2026-12-16", parties: [PARTY] }];
    const other = { ...PARTY, id: "r2", guestName: "Bea" };
    const { user } = open(<LayoutBar venueId="v1" view={{ ...VIEW, needTable: waiting }} />, {
      routes: {
        [CHOOSE]: (req) => {
          const { when } = req.body as { when: { until: string | null } };
          return { body: { ...VIEW, needTable: when.until === null ? [{ date: "2026-12-16", parties: [PARTY, other] }] : waiting } };
        },
      },
    });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Rain/ }));
    expect(await screen.findByText("Nobody else needs a new table.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Until changed" }));
    expect(await screen.findByText("1 party needs a new table")).toBeInTheDocument();
    expect(screen.getByText(/Bea/)).toBeInTheDocument();
    expect(screen.queryByText(/Ana/)).not.toBeInTheDocument();
  });

  it("is only read by someone who can view", () => {
    open(<LayoutBar venueId="v1" view={{ ...VIEW, on: { ...NORMAL, layoutId: "rain", reason: "schedule" } }} />, { role: "read" });
    expect(screen.getByText("Layout: Rain")).toBeInTheDocument();
    expect(screen.getByText("On schedule")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("changing the tables of a layout", () => {
  const newLayout = async (tables = TABLES) => {
    const made = open(<LayoutList venueId="v1" readOnly={false} />, { routes: { "GET /v1/venues/v1/tables": { body: { tables } }, [PUT]: { body: { ...VIEW, version: 4 } } } });
    await made.user.click(await screen.findByRole("button", { name: "New layout" }));
    return { ...made, dialog: within(await screen.findByRole("dialog")) };
  };

  it("closes, joins and adds tables, undoes a step, and saves them together", async () => {
    const { api, user, dialog } = await newLayout();
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await user.click(await dialog.findByRole("button", { name: "T1, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(dialog.getByRole("button", { name: "T1, 2 seats, closed" })).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "T2, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "T3, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "Join" }));
    expect(dialog.getByRole("button", { name: "T2, joined with T3" })).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "More seats" }));
    await user.click(dialog.getByRole("button", { name: "More seats" }));
    await user.click(dialog.getByRole("button", { name: "Separate" }));
    await user.click(dialog.getByRole("button", { name: "Undo last change" }));
    // Tapped again, the two are let go, which brings back what can be done with nothing picked.
    await user.click(dialog.getByRole("button", { name: "T2, joined with T3" }));
    await user.click(dialog.getByRole("button", { name: "T2, joined with T3" }));

    await user.click(dialog.getByRole("button", { name: "Add a table" }));
    await user.click(screen.getByRole("button", { name: "Add table" }));
    expect(await dialog.findByRole("button", { name: "Extra 1, 4 seats" })).toBeInTheDocument();

    await user.click(dialog.getByRole("button", { name: "Save changes" }));
    expect(dialog.getByText("Give the layout a name.")).toBeInTheDocument();
    expect(api.writes()).toEqual([]);
    await user.type(dialog.getByLabelText("Name"), "Snow");
    await user.click(dialog.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Snow is saved. It isn't on yet.")).toBeInTheDocument();
    expect(api.writes()[0].body).toMatchObject({
      expectedVersion: 3,
      layouts: [RAIN, { name: "Snow", changes: { closed: ["t1"], joins: [{ tables: ["t2", "t3"], seats: 6 }], extra: ["extra-1"], moved: [] } }],
      extraTables: [{ id: "extra-1", name: "Extra 1", seats: 4 }],
    });
  });

  it("closes a whole area at once, and opens it again", async () => {
    const { user, dialog } = await newLayout([{ ...table("t1"), zone: "Main" }, table("t2", 100), table("t3", 200)]);
    await user.click(await dialog.findByRole("button", { name: "All of Terrace" }));
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(dialog.getAllByRole("button", { name: /closed$/ }).map((button) => button.getAttribute("aria-label"))).toEqual(["T2, 2 seats, closed", "T3, 2 seats, closed"]);
    await user.click(dialog.getByRole("button", { name: "Open" }));
    expect(dialog.queryByRole("button", { name: /closed$/ })).not.toBeInTheDocument();
  });

  it("moves a table with buttons, as one step to undo", async () => {
    const { user, dialog } = await newLayout();
    await user.click(await dialog.findByRole("button", { name: "T1, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "Move" }));
    for (let step = 0; step < 3; step += 1) await user.click(dialog.getByRole("button", { name: "Move right" }));
    await user.click(dialog.getByRole("button", { name: "Done" }));
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeEnabled();
    await user.click(dialog.getByRole("button", { name: "Undo last change" }));
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("moves a table by dragging it, and a tap alone still picks it", async () => {
    const { api, user, dialog } = await newLayout();
    const t1 = await dialog.findByRole("button", { name: "T1, 2 seats" });
    fireEvent.pointerDown(t1, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(t1, { clientX: 140, clientY: 124 });
    fireEvent.pointerUp(t1);
    // The click that follows a drag is not a tap: what is picked stays as it was.
    fireEvent.click(t1);
    expect(dialog.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeEnabled();
    await user.click(dialog.getByRole("button", { name: "Undo last change" }));
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
    // A press that never leaves its place moves nothing, and the tap picks the table.
    fireEvent.pointerDown(t1, { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(t1);
    await user.click(t1);
    expect(dialog.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(api.writes()).toEqual([]);
  });

  it("keeps a closed table where it is when it is dragged", async () => {
    const { user, dialog } = await newLayout();
    await user.click(await dialog.findByRole("button", { name: "T1, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "Close" }));
    const closed = dialog.getByRole("button", { name: "T1, 2 seats, closed" });
    fireEvent.pointerDown(closed, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(closed, { clientX: 140, clientY: 124 });
    fireEvent.pointerUp(closed);
    // The drag was no step: one Undo takes back the closing.
    await user.click(dialog.getByRole("button", { name: "Undo last change" }));
    expect(dialog.getByRole("button", { name: "T1, 2 seats" })).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Undo last change" })).toBeDisabled();
  });

  it("asks before work that is not saved is left", async () => {
    const { user, dialog } = await newLayout();
    await user.click(await dialog.findByRole("button", { name: "T1, 2 seats" }));
    await user.click(dialog.getByRole("button", { name: "Close" }));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(dialog.getByRole("button", { name: "T1, 2 seats, closed" })).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("takes changes just for now on to how long they last", async () => {
    const { api, user } = open(<LayoutBar venueId="v1" view={VIEW} />, { routes: { [CHOOSE]: { body: VIEW } } });
    await user.click(screen.getByRole("button", { name: "Layout: Normal" }));
    await user.click(screen.getByRole("button", { name: /^Change tables just for now/ }));
    await user.click(await screen.findByRole("button", { name: "T3, 2 seats" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(await screen.findByRole("button", { name: "Use these changes" }));
    await waitFor(() => expect(real(api)).toHaveLength(1));
    expect(real(api)[0].body).toMatchObject({ layoutId: null, changes: { closed: ["t3"] }, extraTables: [], when: { now: true, until: "today" } });
  });
});

describe("the layouts in Settings", () => {
  it("sets when a layout is on by itself, first in the list, and says which it comes before", async () => {
    const winter = { id: "winter", name: "Winter", changes: { ...NO_CHANGES, closed: ["t3"] } };
    const always = { id: "s1", layoutId: "winter", from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], start: null, end: null };
    const { api, user } = open(<LayoutList venueId="v1" readOnly={false} />, { view: { ...VIEW, layouts: [RAIN, winter], schedules: [always] }, routes: { [PUT]: { body: VIEW } } });
    await user.click(await screen.findByRole("button", { name: "More for Rain" }));
    await user.click(await screen.findByRole("menuitem", { name: "Set when it's on" }));
    expect(await screen.findByText("When both apply, Rain is used instead of Winter (Every day).")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Some hours" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/^Rain will come on by itself: Every day · /)).toBeInTheDocument();
    expect(real(api)[0].body).toMatchObject({ schedules: [{ layoutId: "rain", start: "18:00", end: "23:00" }, always] });
  });

  describe("what is planned for later", () => {
    const planned = { id: "c1", layoutId: null, changes: { ...NO_CHANGES, closed: ["t1"] }, startsAt: "2030-06-01T08:00:00.000Z", endsAt: null, by: "Ana", date: "2030-06-01", allDay: true };
    const withPlan = { ...VIEW, choices: [planned] };

    it("lists it, with its name, its day and what it changes, and takes it back", async () => {
      const { api, user } = open(<LayoutList venueId="v1" readOnly={false} />, { view: withPlan, routes: { "DELETE /v1/venues/v1/layouts/choices/c1": { body: VIEW } } });
      expect(await screen.findByText("Coming up")).toBeInTheDocument();
      expect(screen.getByText("Normal with table changes")).toBeInTheDocument();
      expect(screen.getByText("Sat, Jun 1, 2030")).toBeInTheDocument();
      expect(screen.getByText("1 table closed")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Remove Normal with table changes, Sat, Jun 1, 2030" }));
      await waitFor(() => expect(real(api)[0].body).toEqual({ expectedVersion: 3 }));
      expect(await screen.findByText("Normal with table changes won't be used on Sat, Jun 1, 2030.")).toBeInTheDocument();
    });

    it("is read without a way to remove it by someone who can only view", async () => {
      open(<LayoutList venueId="v1" readOnly />, { role: "read", view: withPlan });
      expect(await screen.findByText("Coming up")).toBeInTheDocument();
      expect(screen.getByText("Normal with table changes")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
    });

    it("shows nothing when nothing is planned, or when the time has passed", async () => {
      const past = { ...planned, startsAt: "2020-01-01T08:00:00.000Z", date: "2020-01-01" };
      open(<LayoutList venueId="v1" readOnly={false} />, { view: { ...VIEW, choices: [past] } });
      expect(await screen.findByText("Rain")).toBeInTheDocument();
      expect(screen.queryByText("Coming up")).not.toBeInTheDocument();
    });
  });

  it("asks before a layout is deleted with its schedules, and says that it stops being used", async () => {
    const schedule = { id: "s1", layoutId: "rain", from: null, until: null, days: [1], start: null, end: null };
    const { api, user } = open(<LayoutList venueId="v1" readOnly={false} />, {
      view: { ...VIEW, schedules: [schedule] },
      routes: { [PUT]: { body: { ...VIEW, layouts: [] } } },
    });
    await user.click(await screen.findByRole("button", { name: "More for Rain" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const asked = within(await screen.findByRole("dialog", { name: "Delete Rain?" }));
    expect(asked.getByText("It stops being used, also on the days it's set for.")).toBeInTheDocument();
    expect(real(api)).toEqual([]);
    await user.click(asked.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Rain is deleted.")).toBeInTheDocument();
    expect(real(api)[0].body).toMatchObject({ layouts: [], schedules: [] });
  });

  it("asks before a schedule is removed, and keeps it when asked to", async () => {
    const schedule = { id: "s1", layoutId: "rain", from: null, until: null, days: [1], start: null, end: null };
    const { api, user } = open(<LayoutList venueId="v1" readOnly={false} />, {
      view: { ...VIEW, schedules: [schedule] },
      routes: { [PUT]: { body: VIEW } },
    });
    await user.click(await screen.findByRole("button", { name: /^Change when Rain/ }));
    await user.click(await screen.findByRole("button", { name: "Remove schedule" }));
    const asked = within(await screen.findByRole("dialog", { name: "Remove this schedule?" }));
    expect(real(api)).toEqual([]);
    await user.click(asked.getByRole("button", { name: "Keep schedule" }));
    expect(real(api)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Remove schedule" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Remove this schedule?" })).getByRole("button", { name: "Remove schedule" }));
    await waitFor(() => expect(real(api)[0].body).toMatchObject({ schedules: [] }));
  });

  it("sets a single date whatever days were picked before", async () => {
    const { api, user } = open(<LayoutList venueId="v1" readOnly={false} />, { routes: { [PUT]: { body: VIEW } } });
    await user.click(await screen.findByRole("button", { name: "More for Rain" }));
    await user.click(await screen.findByRole("menuitem", { name: "Set when it's on" }));
    for (const box of await screen.findAllByRole("checkbox")) await user.click(box);
    // With no day picked Save still answers: it saves nothing and leaves the message where it stands.
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(real(api)).toEqual([]);
    expect(screen.getByText("Pick at least one day.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Some dates" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(real(api)[0].body).toMatchObject({ schedules: [{ layoutId: "rain", days: [1, 2, 3, 4, 5, 6, 7] }] }));
  });

  describe("while a colleague changes the layouts too", () => {
    const X1 = { ...table("x1"), name: "Extra 1" };
    const winter = { id: "winter", name: "Winter", changes: { ...NO_CHANGES, extra: ["x1"] } };
    const late = { status: 409, body: { code: "layouts_changed", message: "x", details: { by: "Sam" } } };
    /** Rain is open in the editor with one change made when the layouts become `theirs`. */
    async function editRain(theirs: Layouts) {
      let current = VIEW;
      const made = open(<LayoutList venueId="v1" readOnly={false} />, {
        routes: {
          "GET /v1/venues/v1/layouts": () => ({ body: current }),
          [PUT]: (req) => ((req.body as { expectedVersion: number }).expectedVersion === current.version ? { body: current } : late),
        },
      });
      await made.user.click(await screen.findByRole("button", { name: "Edit Rain" }));
      const dialog = within(await screen.findByRole("dialog"));
      await made.user.click(await dialog.findByRole("button", { name: "T3, 2 seats" }));
      await made.user.click(dialog.getByRole("button", { name: "Close" }));
      current = theirs;
      await made.user.click(dialog.getByRole("button", { name: "Save changes" }));
      return { ...made, dialog };
    }

    it("saves over nothing of theirs: their new layout and its extra table stay", async () => {
      const { api } = await editRain({ ...VIEW, version: 4, layouts: [RAIN, winter], extraTables: [X1] });
      expect(await screen.findByText("Rain is saved.")).toBeInTheDocument();
      expect(real(api).at(-1)?.body).toMatchObject({
        expectedVersion: 4,
        layouts: [{ id: "rain", changes: { closed: ["t1", "t2", "t3"] } }, winter],
        extraTables: [X1],
      });
    });

    it("says so when they changed the same layout, keeps the work, and saves it when asked again", async () => {
      const theirs = { ...VIEW, version: 4, layouts: [{ ...RAIN, changes: { ...NO_CHANGES, closed: ["t1"] } }], undo: { by: "Sam" } };
      const { api, user, dialog } = await editRain(theirs);
      expect(await dialog.findByText(/^Sam changed this while you had it open, so nothing was saved/)).toBeInTheDocument();
      expect(dialog.getByRole("button", { name: "T3, 2 seats, closed" })).toBeInTheDocument();
      await user.click(dialog.getByRole("button", { name: "Save changes" }));
      expect(await screen.findByText("Rain is saved.")).toBeInTheDocument();
      expect(real(api).at(-1)?.body).toMatchObject({ expectedVersion: 4, layouts: [{ changes: { closed: ["t1", "t2", "t3"] } }] });
    });
  });

  it("offers nothing to change to someone who can only view", async () => {
    open(<LayoutList venueId="v1" readOnly />, { role: "read" });
    expect(await screen.findByText("Rain")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("parties without a table", () => {
  it.each([["write", 1], ["read", 0]] as const)("leads someone with the role %s to the seating plan %i times", (role, buttons) => {
    open(<NeedTableNotice days={[{ date: "2030-06-01", parties: [PARTY] }]} />, { role });
    expect(screen.getByText("1 party needs a new table")).toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Find tables" })).toHaveLength(buttons);
  });
});
