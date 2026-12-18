import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FloorTable } from "@/lib/api";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { longDate, shiftIso, todayIso } from "@/lib/date";
import { NavigationProvider } from "@/components/layout/navigation";
import { FloorView } from "./floor-view";

function table(overrides: Partial<FloorTable> = {}): FloorTable {
  return {
    id: "t1",
    name: "Table 1",
    seats: 2,
    zone: "",
    shape: "round",
    posX: 0,
    posY: 0,
    rotation: 0,
    occupied: false,
    ...overrides,
  };
}

/** The summary line of a folded warning, which unfolds its details. */
function summaryOf(warning: HTMLElement): HTMLElement {
  const summary = warning.querySelector<HTMLElement>('[data-slot="collapsible-trigger"]');
  if (!summary) throw new Error("The warning has no summary line");
  return summary;
}

const FLOOR = "GET /v1/venues/v1/floor";
const ITEMS = "GET /v1/venues/v1/floor-items";

function setup(tables: FloorTable[]) {
  mockApi({
    [FLOOR]: { body: { tables } },
    [ITEMS]: { body: { items: [] } },
    "GET /v1/venues/v1/agenda": { body: { reservations: [] } },
    "GET /v1/venues/v1/tables": { body: { tables: [] } },
    "GET /v1/venues/v1/pacing": { body: { pacing: [
      { service: "Dinner", slots: [
        { time: "16:30", capacity: 10, covers: 2 },
        { time: "16:45", capacity: 10, covers: 6 },
      ] },
    ] } },
  });
  renderWithApp(<FloorView venueId="v1" />);
  return userEvent.setup();
}

/** The briefing under the plan: the reservations in effect at the selected time. */
function details() {
  return within(screen.getByRole("heading", { name: "Reservations at this time" }).closest("section") as HTMLElement);
}

describe("FloorView", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    resetApiMocks();
    vi.restoreAllMocks();
  });

  it("counts free and occupied tables and the guests seated", async () => {
    setup([
      table(),
      table({ id: "t2", name: "Table 2", posX: 100 }),
      table({
        id: "t3",
        name: "Table 3",
        posX: 200,
        occupied: true,
        reservationId: "r1",
        guestName: "Ana",
        partySize: 4,
      }),
    ]);
    expect(await within(screen.getByTestId("floor-room")).findByText("4 guests seated")).toBeInTheDocument();
    expect(screen.getByTestId("floor-covers")).toHaveTextContent("4 guests seated");
    expect(screen.getByTestId("floor-covers")).toHaveTextContent("4 seated");
    // The key reads as a count of each state, and lists every state even at zero.
    const legend = within(screen.getByTestId("floor-legend"));
    expect(legend.getByText("Free").closest("li")).toHaveTextContent("2Free");
    expect(legend.getByText("Seated").closest("li")).toHaveTextContent("1Seated");
    expect(legend.getByText("Booked").closest("li")).toHaveTextContent("0Booked");
    expect(legend.getByText("Late").closest("li")).toHaveTextContent("0Late");
    expect(legend.getByText("Over time").closest("li")).toHaveTextContent("0Over time");
  });

  it("tells reserved, late, seated and over-time tables apart by colour, with their times and the guest's name", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 21, 20, 0) });
    setup([
      table({ occupied: true, state: "reserved", reservationId: "r1", guestName: "Rita", partySize: 2, time: "20:00", until: "21:30" }),
      table({ id: "t2", name: "Table 2", posX: 100, occupied: true, state: "reserved", reservationId: "r2", guestName: "Leo", partySize: 2, time: "19:40", until: "21:10" }),
      table({ id: "t3", name: "Table 3", posX: 200, occupied: true, state: "seated", reservationId: "r3", guestName: "Sara", partySize: 4, time: "19:00", until: "20:30" }),
      table({ id: "t4", name: "Table 4", posX: 300, occupied: true, state: "seated", overdue: true, reservationId: "r4", guestName: "Omar", partySize: 2, time: "18:00", until: "19:30" }),
      table({ id: "t5", name: "Table 5", posX: 400 }),
    ]);
    expect(await screen.findByLabelText("Table 1: Rita, 2 guests, due at 20:00")).toHaveAttribute("data-tone", "reserved");
    expect(screen.getByLabelText("Table 2: Leo, 2 guests, late, due at 19:40")).toHaveAttribute("data-tone", "late");
    const seated = screen.getByLabelText("Table 3: Sara, 4 guests, seated until 20:30");
    expect(seated).toHaveAttribute("data-tone", "seated");
    // Under the table, in words: who, and until when.
    expect(within(seated).getByTestId("floor-name-tag")).toHaveTextContent("Sarauntil 20:30");
    expect(within(screen.getByLabelText("Table 1: Rita, 2 guests, due at 20:00")).getByTestId("floor-name-tag")).toHaveTextContent("Ritadue 20:00");
    expect(within(screen.getByLabelText("Table 2: Leo, 2 guests, late, due at 19:40")).getByTestId("floor-name-tag")).toHaveTextContent("Leolate · due 19:40");
    expect(within(screen.getByLabelText("Table 4: Omar, 2 guests, seated, over time since 19:30")).getByTestId("floor-name-tag")).toHaveTextContent("Omarover since 19:30");
    expect(screen.getByLabelText("Table 4: Omar, 2 guests, seated, over time since 19:30")).toHaveAttribute("data-tone", "overdue");
    const legend = within(screen.getByTestId("floor-legend"));
    for (const [label, count] of [["Free", "1"], ["Booked", "1"], ["Late", "1"], ["Seated", "1"], ["Over time", "1"]]) {
      expect(legend.getByText(label).closest("li")).toHaveTextContent(`${count}${label}`);
    }
    vi.useRealTimers();
  });

  it("is live without a time in the address, and asks the server for the room as it is now", async () => {
    const api = mockApi({
      [FLOOR]: { body: { tables: [table()], live: true } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    expect(await screen.findByTestId("floor-selected-time")).toHaveTextContent("Live ·");
    expect(screen.queryByRole("button", { name: "Back to live" })).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/floor").length).toBeGreaterThan(0));
    expect(api.calls("GET", "/v1/venues/v1/floor").every((r) => !r.path.includes("time="))).toBe(true);
    expect(new URLSearchParams(window.location.search).get("time")).toBeNull();
  });

  it("marks page controls, pacing and the floor as print-hidden, preserving the briefing", async () => {
    setup([table()]);
    const heading = await screen.findByRole("heading", { name: "Reservations at this time" });
    const details = heading.closest("section");
    expect(details).toHaveAttribute("data-print-target", "reservation-details");
    expect(details).not.toHaveClass("print:hidden");
    expect(screen.getByTestId("floor-controls")).toHaveClass("print:hidden");
    expect(screen.getByTestId("floor-pacing")).toHaveClass("print:hidden");
    expect(screen.getByTestId("floor-room")).toHaveClass("print:hidden");
  });

  it("clicking a busy timeline slot selects that time on the floor", async () => {
    const user = setup([table()]);
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const slot = await screen.findByTestId("floor-slot-16:45");
    await user.click(slot);
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox", { name: "Time shown on the floor plan" })).toHaveValue("16:45");
    expect(window.location.search).toContain("time=16%3A45");
    expect(screen.getByText("Viewing 16:45")).toBeInTheDocument();
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("updates reservation details when the selected Pacing time changes", async () => {
    mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [
        { time: "16:30", capacity: 10, covers: 2 },
        { time: "16:45", capacity: 10, covers: 2 },
      ] }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "r1", date: "2026-11-21", status: "booked", time: "16:30", partySize: 2, service: "Dinner", guest: { name: "First Guest" } },
        { id: "r2", date: "2026-11-21", status: "booked", time: "16:45", partySize: 2, service: "Dinner", guest: { name: "Later Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByTestId("floor-slot-16:30"));
    expect(await details().findByText("First Guest")).toBeInTheDocument();
    expect(details().queryByText("Later Guest")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("floor-slot-16:45"));
    expect(await details().findByText("Later Guest")).toBeInTheDocument();
    await waitFor(() => expect(details().queryByText("First Guest")).not.toBeInTheDocument());
  });

  it("opens a party listed for the picked time, by pointer or keyboard, with its actions", async () => {
    const first = { id: "r1", date: "2026-11-21", status: "booked", time: "16:30", partySize: 2, service: "Dinner", guest: { name: "First Guest" }, tables: ["t1"] };
    mockApi({
      [FLOOR]: { body: { tables: [table({ occupied: true, state: "reserved", reservationId: "r1", guestName: "First Guest", partySize: 2, time: "16:30" })] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [table()] } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [{ time: "16:30", capacity: 10, covers: 2 }] }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [first] } },
      "GET /v1/venues/v1/reservations/r1": { body: first },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByTestId("floor-slot-16:30"));
    const row = await details().findByRole("button", { name: "Open the 16:30 reservation, First Guest" });
    // The button covers its whole row, which shows where a tap lands with a chevron.
    expect(row.closest("li")).toHaveClass("relative");
    expect(row).toHaveClass("after:absolute", "after:inset-0");

    await user.click(row);
    const panel = await screen.findByRole("dialog", { name: "First Guest" });
    expect(await within(panel).findByRole("button", { name: "Seat" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Cancel reservation" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Edit reservation" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "First Guest" })).not.toBeInTheDocument());
    const again = details().getByRole("button", { name: "Open the 16:30 reservation, First Guest" });
    again.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "First Guest" })).toBeInTheDocument();
  });

  it("includes bookings occupying tables from an earlier arrival", async () => {
    mockApi({
      [FLOOR]: { body: { tables: [table({ occupied: true, reservationId: "r1", guestName: "Guest", partySize: 2 })] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [
        { time: "16:30", capacity: 10, covers: 2 },
        { time: "16:45", capacity: 10, covers: 2 },
      ] }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "r1", date: "2026-11-21", status: "booked", time: "16:30", partySize: 2, service: "Dinner", guest: { name: "Guest" }, commentary: "Peanut allergy" },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    await userEvent.click(await screen.findByTestId("floor-slot-16:45"));
    expect(await screen.findByText("Peanut allergy")).toBeInTheDocument();
  });

  it("plans a reservation at the URL-selected time when a free table is chosen", async () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=18%3A00");
    const user = setup([table()]);
    const free = await screen.findByRole("button", { name: "Table 1, 2 seats, free" });
    free.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "New reservation" })).toBeInTheDocument();
    expect(screen.getByText(`${longDate("2026-11-21")} at 18:00`)).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Walk-in" })).not.toBeInTheDocument();
  });

  it("has separate actions for reserving a selected time and seating a walk-in right now", async () => {
    const user = setup([table()]);
    await user.click(await screen.findByRole("button", { name: "Seat walk-in" }));
    expect(screen.getByRole("dialog", { name: "Walk-in" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "New reservation" }));
    expect(screen.getByRole("dialog", { name: "New reservation" })).toBeInTheDocument();
  });

  it("does not open a new reservation from an occupied table and names who is there", async () => {
    setup([table({ occupied: true, reservationId: "r1", guestName: "Ana", partySize: 2 })]);
    expect(await screen.findByLabelText("Table 1: Ana, 2 guests")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New reservation" })).toBeInTheDocument();
  });

  describe("moving a seated reservation without dragging", () => {
    const seated = table({
      occupied: true,
      reservationId: "r1",
      guestName: "Ana",
      partySize: 4,
    });
    const tables = [
      seated,
      table({ id: "t2", name: "Table 2", seats: 2, posX: 100 }),
      table({ id: "t3", name: "Table 3", seats: 6, posX: 200 }),
      table({ id: "t4", name: "Table 4", seats: 4, posX: 300 }),
    ];
    const RESERVATION = {
      id: "r1",
      guest: { name: "Ana", contact: "ana@example.com" },
      partySize: 4,
      date: "2026-11-18",
      time: "20:00",
      service: "dinner",
      status: "booked",
      tables: ["t1"],
      bookedVia: "staff",
    };

    function setupMove(list: FloorTable[]) {
      const api = mockApi({
        [FLOOR]: { body: { tables: list } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [] } },
        "GET /v1/venues/v1/tables": { body: { tables: list } },
        "GET /v1/venues/v1/reservations/r1": { body: RESERVATION },
        "POST /v1/venues/v1/reservations/r1/modify": { body: RESERVATION },
      });
      renderWithApp(<FloorView venueId="v1" />);
      return { api, user: userEvent.setup() };
    }

    /** Starts a move from the card over the table: the plan then waits for a tap on a free table. */
    async function openMove() {
      const node = await screen.findByLabelText("Table 1: Ana, 4 guests");
      act(() => node.focus());
      fireEvent.click(await screen.findByRole("button", { name: "Move" }));
      expect(await screen.findByTestId("floor-moving")).toHaveTextContent("Moving Ana. Tap a free table.");
    }

    async function openMoveList() {
      await openMove();
      fireEvent.click(screen.getByRole("button", { name: "Choose from a list" }));
    }

    it("moves the party to the free table tapped on the plan, and offers to undo it", async () => {
      const { api, user } = setupMove(tables);
      await openMove();
      await user.click(screen.getByRole("button", { name: "Table 3, 6 seats, free" }));
      await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")).toHaveLength(1));
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")[0].body).toEqual({ tables: ["t3"] });
      expect(screen.queryByTestId("floor-moving")).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "New reservation" })).not.toBeInTheDocument();
      await user.click(await screen.findByRole("button", { name: "Undo" }));
      await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")).toHaveLength(2));
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")[1].body).toEqual({ tables: ["t1"] });
    });

    it("leaves everything as it was when the move is cancelled", async () => {
      const { api, user } = setupMove(tables);
      await openMove();
      await user.click(screen.getByRole("button", { name: "Cancel move" }));
      expect(screen.queryByTestId("floor-moving")).not.toBeInTheDocument();
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")).toHaveLength(0);
    });

    it("can list the free tables instead, those that fit first", async () => {
      setupMove(tables);
      await openMoveList();
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Move Ana")).toBeInTheDocument();
      const names = within(dialog)
        .getAllByRole("button", { name: /^Move to / })
        .map((b) => b.getAttribute("aria-label"));
      expect(names).toEqual(["Move to Table 4", "Move to Table 3", "Move to Table 2"]);
      expect(within(dialog).getByText("2 seats, too small")).toBeInTheDocument();
    });

    it("opens the reservation on a tap, with its actions and a way to move it on the plan", async () => {
      const { api, user } = setupMove(tables);
      const node = await screen.findByLabelText("Table 1: Ana, 4 guests");
      fireEvent.pointerDown(node, { pointerType: "touch" });
      fireEvent.click(node);
      const panel = await screen.findByRole("dialog", { name: "Ana" });
      expect(await within(panel).findByRole("button", { name: "Seat" })).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Cancel reservation" })).toBeInTheDocument();
      await user.click(within(panel).getByRole("button", { name: "Pick on floor plan" }));
      expect(await screen.findByTestId("floor-moving")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ana" })).not.toBeInTheDocument());
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")).toHaveLength(0);
    });

    it("moves the reservation to the table chosen from the list and closes", async () => {
      const { api, user } = setupMove(tables);
      await openMoveList();
      await user.click(await screen.findByRole("button", { name: "Move to Table 3" }));
      await waitFor(() =>
        expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")).toHaveLength(1),
      );
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")[0].body).toEqual({
        tables: ["t3"],
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("says so when no table is free", async () => {
      setupMove([seated, table({ id: "t2", name: "Table 2", occupied: true, reservationId: "r2" })]);
      await openMoveList();
      expect(await screen.findByText("There are no free tables right now.")).toBeInTheDocument();
    });

    it("does not offer to move a free table: it offers to seat someone there", async () => {
      const { user } = setupMove(tables);
      await user.click(await screen.findByRole("button", { name: "Table 2, 2 seats, free" }));
      const dialog = await screen.findByRole("dialog", { name: "Table 2 · 2 seats" });
      expect(within(dialog).getByRole("button", { name: "Seat a walk-in here" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "New reservation here" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Move" })).not.toBeInTheDocument();
    });
  });

  describe("running service from the live floor", () => {
    const arriving = { id: "r1", date: "2026-11-21", status: "booked", time: "20:00", partySize: 2, durationMinutes: 90, service: "Dinner", guest: { name: "Rita Mora" }, tables: [] };
    const waiting = { id: "r2", date: "2026-11-21", status: "booked", time: "20:15", partySize: 2, durationMinutes: 90, service: "Dinner", guest: { name: "Leo Paz" }, tables: ["t2"] };
    const seatedParty = { id: "r3", date: "2026-11-21", status: "seated", time: "19:00", partySize: 4, durationMinutes: 90, service: "Dinner", guest: { name: "Sara Gil" }, tables: ["t3"] };
    const overstaying = { id: "r4", date: "2026-11-21", status: "seated", time: "18:00", partySize: 2, durationMinutes: 90, service: "Dinner", guest: { name: "Omar Rey" }, tables: ["t4"] };
    const room = [
      table(),
      table({ id: "t2", name: "Table 2", posX: 100, occupied: true, state: "reserved", reservationId: "r2", guestName: "Leo Paz", partySize: 2, time: "20:15", until: "21:45" }),
      table({ id: "t3", name: "Table 3", seats: 4, posX: 200, occupied: true, state: "seated", reservationId: "r3", guestName: "Sara Gil", partySize: 4, time: "19:00", until: "20:30" }),
      table({ id: "t4", name: "Table 4", posX: 300, occupied: true, state: "seated", overdue: true, reservationId: "r4", guestName: "Omar Rey", partySize: 2, time: "18:00", until: "19:30" }),
    ];

    function setupService(role?: "read") {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 21, 20, 12) });
      const ok = (req: { body: unknown }) => ({ body: req.body ?? {} });
      const api = mockApi({
        [FLOOR]: { body: { tables: room, live: true } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [arriving, waiting, seatedParty, overstaying] } },
        "GET /v1/venues/v1/tables": { body: { tables: room } },
        "POST /v1/venues/v1/reservations/r1/status": ok,
        "POST /v1/venues/v1/reservations/r1/modify": ok,
        "POST /v1/venues/v1/reservations/r2/status": ok,
        "POST /v1/venues/v1/reservations/r3/status": ok,
        "GET /v1/venues/v1/reservations/r3": { body: seatedParty },
      });
      renderWithApp(
        role ? (
          <NavigationProvider value={{ role, goTo: () => {} }}>
            <FloorView venueId="v1" />
          </NavigationProvider>
        ) : (
          <FloorView venueId="v1" />
        ),
      );
      return { api, user: userEvent.setup() };
    }

    afterEach(() => vi.useRealTimers());

    it("lists who is arriving and who is seated beside the plan, with late and over-time marked", async () => {
      setupService();
      const rail = within(await screen.findByTestId("floor-service"));
      expect(await rail.findByRole("button", { name: "Open the 20:00 reservation, Rita Mora" })).toBeInTheDocument();
      const late = rail.getByRole("button", { name: "Open the 20:00 reservation, Rita Mora" }).closest("li") as HTMLElement;
      expect(within(late).getByText("Late")).toBeInTheDocument();
      expect(within(late).getByText("Needs a table")).toBeInTheDocument();
      const due = rail.getByRole("button", { name: "Open the 20:15 reservation, Leo Paz" }).closest("li") as HTMLElement;
      expect(within(due).queryByText("Late")).not.toBeInTheDocument();
      expect(within(due).getByText("Table 2")).toBeInTheDocument();
      expect(rail.getByText("until 20:30")).toBeInTheDocument();
      expect(rail.getByText("over time since 19:30")).toBeInTheDocument();
    });

    it("keeps a party that never arrived in sight, and counts only the parties the list shows", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 21, 20, 12) });
      const missed = { ...arriving, id: "r9", time: "17:30", guest: { name: "Nora Vidal" }, tables: ["t2"] };
      const muchLater = { ...arriving, id: "r8", time: "23:30", guest: { name: "Ivo Sanz" } };
      mockApi({
        [FLOOR]: { body: { tables: room, live: true } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [arriving, seatedParty, missed, muchLater] } },
        "GET /v1/venues/v1/tables": { body: { tables: room } },
      });
      renderWithApp(<FloorView venueId="v1" />);
      const rail = within(await screen.findByTestId("floor-service"));
      const group = (await rail.findByRole("heading", { name: /Didn't arrive/ })).closest("section") as HTMLElement;
      expect(within(group).getByRole("button", { name: "Open the 17:30 reservation, Nora Vidal" })).toBeInTheDocument();
      expect(within(group).getByRole("button", { name: "Seat Nora Vidal" })).toBeInTheDocument();
      expect(rail.queryByText("Ivo Sanz")).not.toBeInTheDocument();
      expect(rail.getByText("1 more party arrives later")).toBeInTheDocument();
      expect(within(screen.getByTestId("floor-pane-switch")).getByRole("radio", { name: "Guests 3 parties" })).toHaveTextContent("3");
    });

    it("marks nobody late on a day that is not today, however the clock reads", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 21, 20, 12) });
      window.history.replaceState(null, "", "/?view=floor&date=2026-11-22");
      const missed = { ...arriving, id: "r9", date: "2026-11-22", time: "17:30", guest: { name: "Nora Vidal" } };
      const due = { ...arriving, id: "r7", date: "2026-11-22", time: "20:00", guest: { name: "Pia Roca" } };
      mockApi({
        [FLOOR]: { body: { tables: room } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [missed, due] } },
        "GET /v1/venues/v1/tables": { body: { tables: room } },
      });
      renderWithApp(<FloorView venueId="v1" />);
      const rail = within(await screen.findByTestId("floor-service"));
      expect(await rail.findByRole("button", { name: "Open the 17:30 reservation, Nora Vidal" })).toBeInTheDocument();
      expect(rail.getByRole("button", { name: "Open the 20:00 reservation, Pia Roca" })).toBeInTheDocument();
      expect(rail.queryByText("Late")).not.toBeInTheDocument();
    });

    it("seats a booked party and ends a visit with one tap each", async () => {
      const { api, user } = setupService();
      await user.click(await screen.findByRole("button", { name: "Seat Leo Paz" }));
      await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r2/status")).toHaveLength(1));
      expect(api.calls("POST", "/v1/venues/v1/reservations/r2/status")[0].body).toEqual({ status: "seated" });
      await user.click(screen.getByRole("button", { name: "End the visit of Sara Gil" }));
      await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r3/status")).toHaveLength(1));
      expect(api.calls("POST", "/v1/venues/v1/reservations/r3/status")[0].body).toEqual({ status: "attended" });
      expect(await screen.findByText("Visit ended for Sara Gil")).toBeInTheDocument();
    });

    it("opens the reservation from its name, where it can be cancelled or given another table", async () => {
      const { user } = setupService();
      await user.click(await screen.findByRole("button", { name: "Open the 19:00 reservation, Sara Gil" }));
      const panel = await screen.findByRole("dialog", { name: "Sara Gil" });
      expect(await within(panel).findByRole("button", { name: "End visit" })).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Cancel reservation" })).toBeInTheDocument();
    });

    it("gives a free table to a booked party and seats it there in one step", async () => {
      const { api, user } = setupService();
      await user.click(await screen.findByRole("button", { name: "Table 1, 2 seats, free" }));
      const dialog = await screen.findByRole("dialog", { name: "Table 1 · 2 seats" });
      await user.click(within(dialog).getByRole("button", { name: "Seat Rita Mora at Table 1" }));
      await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r1/status")).toHaveLength(1));
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/modify")[0].body).toEqual({ tables: ["t1"] });
      expect(api.calls("POST", "/v1/venues/v1/reservations/r1/status")[0].body).toEqual({ status: "seated" });
      expect(api.writes().map((r) => r.path.split("/").pop())).toEqual(["modify", "status"]);
    });

    it("seats a walk-in at the free table that was tapped", async () => {
      const { user } = setupService();
      await user.click(await screen.findByRole("button", { name: "Table 1, 2 seats, free" }));
      await user.click(await screen.findByRole("button", { name: "Seat a walk-in here" }));
      expect(await screen.findByRole("dialog", { name: "Seat at Table 1" })).toBeInTheDocument();
    });

    it("shows the room to someone who can only read, without any way to change it", async () => {
      setupService("read");
      const rail = within(await screen.findByTestId("floor-service"));
      expect(await rail.findByRole("button", { name: "Open the 19:00 reservation, Sara Gil" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Seat Leo Paz" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "End the visit of Sara Gil" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit seating plan" })).not.toBeInTheDocument();
    });
  });

  it("shows the empty state when there are no tables", async () => {
    setup([]);
    expect(await screen.findByText("No tables yet")).toBeInTheDocument();
  });
  it("restores the selected day and booking-load time from a shared URL", async () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=16%3A45");
    setup([table()]);
    expect(await screen.findByTestId("floor-slot-16:45")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Date" })).toBeInTheDocument();
    expect(screen.getByText(/^Fri, Nov 20/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Time shown on the floor plan" })).toHaveValue("16:45");
  });

  it("gives date and time their own responsive toolbar without squeezing the page title", async () => {
    setup([table()]);
    await screen.findByRole("heading", { name: "Busy times" });
    const toolbar = screen.getByTestId("floor-filter-bar");
    expect(toolbar).toHaveClass("flex-col", "sm:flex-row", "min-w-0");
    expect(screen.getByLabelText("Date").closest("[data-slot=date-field]")?.parentElement).toHaveClass("w-full", "min-w-0", "sm:w-auto");
    const timePicker = screen.getByRole("combobox", { name: "Time shown on the floor plan" }).closest("[data-slot=time-field]");
    expect(timePicker).toHaveClass("border", "rounded-md");
    expect(screen.getByTestId("floor-selected-time")).toHaveTextContent(/^Live · /);
  });

  it("keeps off-slot time selections aligned across the timeline, floor query and reservation details", async () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A46");
    const api = mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [
        { time: "16:30", capacity: 10, covers: 2 },
        { time: "16:45", capacity: 10, covers: 2 },
        { time: "17:00", capacity: 10, covers: 0 },
      ] }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "early", date: "2026-11-21", status: "booked", time: "16:30", partySize: 2, service: "Dinner", guest: { name: "Early Guest" } },
        { id: "late", date: "2026-11-21", status: "booked", time: "16:45", partySize: 2, service: "Dinner", guest: { name: "Later Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const user = userEvent.setup();
    const slot = await screen.findByTestId("floor-slot-16:45");
    expect(slot).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox", { name: "Time shown on the floor plan" })).toHaveValue("16:46");
    expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Viewing 16:46");
    expect(await details().findByText("Later Guest")).toBeInTheDocument();
    expect(details().queryByText("Early Guest")).not.toBeInTheDocument();
    expect(api.calls("GET", "/v1/venues/v1/floor").some((r) => r.path.includes("time=16:46"))).toBe(true);

    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    await user.selectOptions(screen.getByRole("combobox", { name: "Time shown on the floor plan" }), "16:30");
    expect(await details().findByText("Early Guest")).toBeInTheDocument();
    await waitFor(() => expect(details().queryByText("Later Guest")).not.toBeInTheDocument());
    expect(screen.getByTestId("floor-slot-16:30")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Viewing 16:30");
    expect(api.calls("GET", "/v1/venues/v1/floor").some((r) => r.path.includes("time=16:30"))).toBe(true);
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("goes back to the live room from a planned time, without adding to Back history", async () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=16%3A30");
    setup([table()]);
    const user = userEvent.setup();
    expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Viewing 16:30");
    expect(screen.getByText(/tables show who's booked then\./)).toBeInTheDocument();
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    await user.click(screen.getByRole("button", { name: "Back to live" }));
    expect(replace).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    const params = new URLSearchParams(window.location.search);
    expect(params.get("date")).toBeNull();
    expect(params.get("time")).toBeNull();
    expect(params.get("view")).toBe("floor");
    expect(screen.getByText(/^Today · /)).toBeInTheDocument();
    expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Live ·");
  });

  describe("another day", () => {
    const TOMORROW = shiftIso(todayIso(), 1);
    const booking = (id: string, time: string, status = "booked") => ({ id, date: TOMORROW, time, service: "Dinner", partySize: 2, status, version: 1, guest: { name: id }, tables: [] });
    function setupDay(reservations: unknown[]) {
      const api = mockApi({
        [FLOOR]: { body: { tables: [table()] } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations } },
        "GET /v1/venues/v1/tables": { body: { tables: [] } },
        "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [{ time: "16:30", capacity: 10, covers: 2 }] }] } },
      });
      renderWithApp(<FloorView venueId="v1" />);
      return api;
    }

    it("starts at the first reservation of the day, not at the clock", async () => {
      window.history.replaceState(null, "", `/?view=floor&date=${TOMORROW}`);
      const api = setupDay([booking("late", "21:00"), booking("cancelled", "12:00", "cancelled"), booking("early", "18:15")]);
      await waitFor(() => expect(screen.getByRole("combobox", { name: "Time shown on the floor plan" })).toHaveValue("18:15"));
      expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Viewing 18:15");
      await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/floor").some((r) => r.path.includes("time=18:15"))).toBe(true));
      expect(new URLSearchParams(window.location.search).get("time")).toBeNull();
    });

    it("keeps a time that was picked, and the clock for a day with nothing booked", async () => {
      window.history.replaceState(null, "", `/?view=floor&date=${TOMORROW}&time=17%3A00`);
      setupDay([booking("early", "18:15")]);
      await screen.findByTestId("floor-slot-16:30");
      expect(screen.getByTestId("floor-selected-time")).toHaveTextContent("Viewing 17:00");
    });

    it("drops the time picked for another day when the day changes", async () => {
      window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=16%3A30");
      setupDay([]);
      await userEvent.click(screen.getByRole("button", { name: "Next day" }));
      const params = new URLSearchParams(window.location.search);
      expect(params.get("date")).toBe("2026-11-21");
      expect(params.get("time")).toBeNull();
    });

    it("shows the busy times above the room, while today's live room keeps them below", async () => {
      window.history.replaceState(null, "", `/?view=floor&date=${TOMORROW}`);
      setupDay([booking("early", "18:15")]);
      const pacing = await screen.findByTestId("floor-pacing");
      const room = screen.getByTestId("floor-room");
      expect(pacing.compareDocumentPosition(room) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      cleanup();
      window.history.replaceState(null, "", "/?view=floor");
      setupDay([]);
      const livePacing = await screen.findByTestId("floor-pacing");
      expect(screen.getByTestId("floor-room").compareDocumentPosition(livePacing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe("the less frequent actions of a wide screen, which has no + bar", () => {
    function inDashboard(role: "admin" | "write") {
      window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A45");
      mockApi({
        [FLOOR]: { body: { tables: [table()] } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/tables": { body: { tables: [] } },
        "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "Dinner", slots: [{ time: "16:45", covers: 2, capacity: 10 }] }] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [] } },
      });
      const openFreeTimes = vi.fn();
      renderWithApp(
        <NavigationProvider value={{ goTo: vi.fn(), openFreeTimes, role }}>
          <FloorView venueId="v1" />
        </NavigationProvider>,
      );
      return { openFreeTimes, user: userEvent.setup() };
    }

    it("finds a free time on the day being looked at", async () => {
      const { openFreeTimes, user } = inDashboard("write");
      await screen.findByTestId("floor-slot-16:45");
      await user.click(screen.getByRole("button", { name: "More actions" }));
      // Only an admin may add opening hours, so nobody else is shown the way to a form that would be refused.
      expect(screen.queryByRole("menuitem", { name: "Add opening hours" })).not.toBeInTheDocument();

      await user.click(await screen.findByRole("menuitem", { name: "Find a free time" }));

      expect(openFreeTimes).toHaveBeenCalledExactlyOnceWith({ date: "2026-11-21" });
    });

    it("lets an admin add opening hours without leaving the floor", async () => {
      const { user } = inDashboard("admin");
      await screen.findByTestId("floor-slot-16:45");
      await user.click(screen.getByRole("button", { name: "More actions" }));
      await user.click(await screen.findByRole("menuitem", { name: "Add opening hours" }));

      const form = await screen.findByRole("dialog");
      expect(within(form).getByText("Opens")).toBeInTheDocument();
      expect(within(form).getByText("Closes")).toBeInTheDocument();
    });
  });

  it("opens printing from the Floor header and can print the entire day rather than the current snapshot", async () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A45");
    mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [
        { service: "Dinner", slots: [
          { time: "16:30", covers: 2, capacity: 10 },
          { time: "16:45", covers: 2, capacity: 10 },
        ] },
      ] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "earlier", date: "2026-11-21", status: "booked", time: "16:30", partySize: 2, service: "Dinner", guest: { name: "Earlier Guest" } },
        { id: "later", date: "2026-11-21", status: "booked", time: "16:45", partySize: 2, service: "Dinner", guest: { name: "Later Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const user = userEvent.setup();
    await screen.findByTestId("floor-slot-16:45");
    // Printing is one of the less frequent actions, behind "More actions".
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(await screen.findByRole("dialog", { name: "Print reservations" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Selected time" })).toBeChecked();
    const sheet = document.querySelector("[data-reservation-print-root]");
    await waitFor(() => expect(sheet).toHaveTextContent("Later Guest"));
    expect(sheet).not.toHaveTextContent("Earlier Guest");

    await user.click(screen.getByRole("radio", { name: "Full day" }));
    expect(sheet).toHaveTextContent("Earlier Guest");
    expect(sheet).toHaveTextContent("Later Guest");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    // Back on the page, the dialog's own Print button is gone with it.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Print" })).not.toBeInTheDocument());
    expect(window.location.search).toContain("time=16%3A45");
  });

  it("flags existing 60-minute turns that would collide under the new 90-minute plan", async () => {
    mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [
        { id: "t1", name: "Table 1", seats: 2, zone: "", shape: "round" },
      ] } },
      "GET /v1/venues/v1/config": { body: { turnTimes: [{ upTo: 1000, minutes: 90 }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "a", date: "2026-11-21", time: "17:00", status: "booked", partySize: 2, tables: ["t1"], guest: { name: "First Guest" } },
        { id: "b", date: "2026-11-21", time: "18:00", status: "booked", partySize: 2, tables: ["t1"], guest: { name: "Next Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const warning = await screen.findByTestId("floor-planning-conflicts");
    expect(warning).toHaveTextContent("1 overlap on the same table");
    await userEvent.click(summaryOf(warning));
    expect(warning).toHaveTextContent("First Guest");
    expect(warning).toHaveTextContent("Next Guest");
    expect(warning).toHaveTextContent("30 min overlap");
  });

  it("tells a party saved without a table as work to do, in amber, not as a clash", async () => {
    mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [
        { id: "t1", name: "Table 1", seats: 2, zone: "", shape: "round" },
      ] } },
      "GET /v1/venues/v1/config": { body: { turnTimes: [{ upTo: 1000, minutes: 90 }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "a", date: "2026-11-21", time: "17:00", durationMinutes: 90, status: "booked", partySize: 2, tables: ["t1"], guest: { name: "First Guest" } },
        { id: "b", date: "2026-11-21", time: "17:00", durationMinutes: 90, status: "booked", partySize: 2, tables: [], guest: { name: "Waiting Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const warning = await screen.findByTestId("floor-planning-conflicts");
    expect(warning).toHaveTextContent("More parties than tables at the busiest time");
    expect(warning).toHaveAttribute("data-tone", "warning");
  });

  it("distinguishes saved short allocations and immediate turns from real table conflicts", async () => {
    mockApi({
      [FLOOR]: { body: { tables: [table()] } },
      [ITEMS]: { body: { items: [] } },
      "GET /v1/venues/v1/tables": { body: { tables: [
        { id: "t1", name: "Table 1", seats: 2, zone: "", shape: "round" },
      ] } },
      "GET /v1/venues/v1/config": { body: { turnTimes: [{ upTo: 1000, minutes: 90 }] } },
      "GET /v1/venues/v1/agenda": { body: { reservations: [
        { id: "a", date: "2026-11-21", time: "17:00", durationMinutes: 60, status: "booked", partySize: 2, tables: ["t1"], guest: { name: "First Guest" } },
        { id: "b", date: "2026-11-21", time: "18:00", durationMinutes: 90, status: "booked", partySize: 2, tables: ["t1"], guest: { name: "Next Guest" } },
      ] } },
    });
    renderWithApp(<FloorView venueId="v1" />);
    const warning = await screen.findByTestId("floor-planning-conflicts");
    expect(warning).toHaveTextContent("Tight timings");
    await userEvent.click(summaryOf(warning));
    expect(warning).toHaveTextContent("Reservations shorter than usual");
    expect(warning).toHaveTextContent("First Guest");
    expect(warning).toHaveTextContent("60 min, usually 90");
    expect(warning).toHaveTextContent("Back-to-back reservations");
    expect(warning).toHaveTextContent("Next Guest");
    expect(screen.queryByTestId("floor-actual-conflicts")).not.toBeInTheDocument();
    expect(screen.queryByTestId("floor-peak-parties-warning")).not.toBeInTheDocument();
  });

  describe("the way to edit the tables", () => {
    function withRole(role: "admin" | "write") {
      mockApi({
        [FLOOR]: { body: { tables: [table()] } },
        [ITEMS]: { body: { items: [] } },
        "GET /v1/venues/v1/tables": { body: { tables: [] } },
        "GET /v1/venues/v1/agenda": { body: { reservations: [] } },
        "GET /v1/venues/v1/pacing": { body: { pacing: [] } },
      });
      const goTo = vi.fn();
      renderWithApp(
        <NavigationProvider value={{ goTo, role }}>
          <FloorView venueId="v1" />
        </NavigationProvider>,
      );
      return { goTo, user: userEvent.setup() };
    }

    it("takes an admin from the more-actions menu straight to the Tables of Settings", async () => {
      const { goTo, user } = withRole("admin");
      await user.click(await screen.findByRole("button", { name: "More actions" }));
      await user.click(await screen.findByRole("menuitem", { name: "Edit tables" }));
      expect(goTo).toHaveBeenCalledExactlyOnceWith("setup", "tables");
    });

    it("offers it to nobody who may not edit the tables", async () => {
      const { user } = withRole("write");
      await user.click(await screen.findByRole("button", { name: "More actions" }));
      await screen.findByRole("menuitem", { name: "Print" });
      expect(screen.queryByRole("menuitem", { name: "Edit tables" })).not.toBeInTheDocument();
    });
  });
});
