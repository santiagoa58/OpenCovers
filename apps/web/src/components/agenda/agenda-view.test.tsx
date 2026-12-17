import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Reservation } from "@/lib/api";
import { NavigationProvider } from "@/components/layout/navigation";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AgendaView } from "./agenda-view";

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: "r1",
    venueId: "v1",
    date: "2026-11-20",
    time: "20:30",
    service: "dinner",
    partySize: 2,
    status: "booked",
    version: 1,
    bookedVia: "staff",
    guest: { name: "Jane Doe", contact: "jane@example.com", consent: "unknown" },
    ...overrides,
  };
}

const AGENDA = "GET /v1/venues/v1/agenda";
const TABLES_ROUTE = "GET /v1/venues/v1/tables";
const MODIFY = "POST /v1/venues/v1/reservations/r1/modify";
const STATUS = "POST /v1/venues/v1/reservations/r1/status";

const TABLES = [
  { id: "t1", name: "Table 1", seats: 2, zone: "", shape: "rect", posX: 0, posY: 0, rotation: 0 },
  { id: "t2", name: "Table 2", seats: 4, zone: "", shape: "rect", posX: 0, posY: 0, rotation: 0 },
];

function setup(initial: Reservation, extra: Parameters<typeof mockApi>[0] = {}) {
  const state = { current: initial };
  const api = mockApi({
    [AGENDA]: () => ({ body: { reservations: [state.current] } }),
    ...extra,
  });
  renderWithApp(<AgendaView venueId="v1" />);
  return { api, state, user: userEvent.setup() };
}

function rowOf(guest: string) {
  return screen.getByText(guest).closest("[data-slot=reservation-row]") as HTMLElement;
}

async function openRowMenu(user: ReturnType<typeof userEvent.setup>, guest = "Jane Doe") {
  const row = (await screen.findByText(guest)).closest("[data-slot=reservation-row]") as HTMLElement;
  await user.click(within(row).getByRole("button", { name: /^More actions for/ }));
}

describe("AgendaView actions", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("opens the shared print dialog from Agenda without navigating to Floor plan", async () => {
    const { user } = setup(reservation(), {
      "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
    });
    await screen.findByText("Jane Doe");
    await user.click(screen.getByRole("button", { name: "Print" }));
    expect(screen.getByRole("dialog", { name: "Print reservations" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Full day" })).toBeChecked();
    expect(document.querySelector("[data-reservation-print-root]")).toHaveTextContent("Jane Doe");
    expect(screen.getByRole("button", { name: "Print list" })).toBeEnabled();
    expect(window.location.search).not.toContain("view=floor");
  });

  it("lists the reservations of the day", async () => {
    setup(reservation());

    expect(await screen.findByText("Jane Doe")).toBeInTheDocument();
    expect(screen.getByText("20:30")).toBeInTheDocument();
    expect(screen.getByText("Booked")).toBeInTheDocument();
  });

  it("seats a booked reservation and refreshes the list", async () => {
    const { api, state, user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/r1/status": () => {
        state.current = reservation({ status: "seated", version: 2 });
        return { body: state.current };
      },
    });
    await openRowMenu(user);
    const agendaCallsBefore = api.calls("GET", "/v1/venues/v1/agenda").length;

    await user.click(await screen.findByRole("menuitem", { name: "Seat" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].path).toBe("/v1/venues/v1/reservations/r1/status");
    expect(api.writes()[0].body).toEqual({ status: "seated" });
    expect(api.writes()[0].headers["Idempotency-Key"]).toBeTruthy();
    await waitFor(() => expect(within(rowOf("Jane Doe")).getByText("Seated")).toBeInTheDocument());
    expect(api.calls("GET", "/v1/venues/v1/agenda").length).toBeGreaterThan(agendaCallsBefore);
  });

  it("marks a booked reservation as no-show", async () => {
    const { api, state, user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/r1/status": () => {
        state.current = reservation({ status: "no_show", version: 2 });
        return { body: state.current };
      },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "No-show" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toEqual({ status: "no_show" });
    expect(await screen.findByText("No-show")).toBeInTheDocument();
  });

  it("marks a seated reservation as attended", async () => {
    const { api, state, user } = setup(reservation({ status: "seated" }), {
      "POST /v1/venues/v1/reservations/r1/status": () => {
        state.current = reservation({ status: "attended", version: 3 });
        return { body: state.current };
      },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "End visit" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toEqual({ status: "attended" });
    // The filter above the list says "Ended" too, so the row's badge is the second one.
    await waitFor(() => expect(screen.getAllByText("Ended").length).toBeGreaterThan(1));
  });

  it("offers undo for a mistakenly completed reservation", async () => {
    const { api, state, user } = setup(reservation({ status: "attended" }), {
      "POST /v1/venues/v1/reservations/r1/status": () => {
        state.current = reservation({ status: "seated", version: 4 });
        return { body: state.current };
      },
    });
    await openRowMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Reopen visit" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toEqual({ status: "seated" });
    await waitFor(() => expect(within(rowOf("Jane Doe")).getByText("Seated")).toBeInTheDocument());
  });

  it("shows shared-table names below the reservation label", async () => {
    setup(reservation({ guest: { name: "Kane / Pruss / Rhatigan" }, commentary: "Guests: Elsa Kane (#322); Gene Pruss (#619); Elizabeth Rhatigan (#613)." }));
    expect(await screen.findByText("Kane / Pruss / Rhatigan")).toBeInTheDocument();
    expect(screen.getByText(/Elsa Kane \(#322\).*Gene Pruss/)).toBeInTheDocument();
  });

  it("cancels a reservation, confirms it and refreshes the list", async () => {
    const { api, state, user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/r1/cancel": () => {
        state.current = reservation({ status: "cancelled", version: 2 });
        return { body: state.current };
      },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Cancel reservation" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].path).toBe("/v1/venues/v1/reservations/r1/cancel");
    // The toast that offers Undo leaves when the cancel is sent; `use-reservation-actions.test.tsx` covers it.
    expect(await screen.findByText("Cancelled")).toBeInTheDocument();
  });

  it("shows the API error when a status change is refused and keeps the row", async () => {
    const { user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/r1/status": {
        status: 409,
        body: { code: "invalid_transition" },
      },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "Seat" }));

    expect(await screen.findByText("This reservation can't change to that status. Check its current status first.")).toBeInTheDocument();
    expect(screen.getByText("Booked")).toBeInTheDocument();
  });

  it("shows the API error when a cancel is refused", async () => {
    const { user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/r1/cancel": {
        status: 409,
        body: { code: "already_cancelled" },
      },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Cancel reservation" }));

    expect(await screen.findByText("This reservation is already cancelled.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("asks before cancelling and writes nothing when the guest is kept", async () => {
    const { api, user } = setup(reservation());
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "Cancel" }));
    expect(await screen.findByRole("heading", { name: "Cancel this reservation?" })).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Keep reservation" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.writes()).toHaveLength(0);
    expect(screen.getByText("Booked")).toBeInTheDocument();
  });

  it("lets staff undo the status of a finished reservation", async () => {
    const { user } = setup(reservation({ status: "attended" }));
    await openRowMenu(user);

    expect(await screen.findByRole("menuitem", { name: "Edit reservation" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Reopen visit" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Seat" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("opens the walk-in dialog from the agenda and sends the walk-in", async () => {
    const { api, user } = setup(reservation(), {
      "POST /v1/venues/v1/reservations/walk-in": { body: reservation({ id: "r2" }) },
    });
    await screen.findByText("Jane Doe");

    await user.click(screen.getByRole("button", { name: "Seat walk-in" }));
    await user.type(await screen.findByLabelText("Guest name"), "Sam");
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].path).toBe("/v1/venues/v1/reservations/walk-in");
    expect(api.writes()[0].body).toEqual({
      partySize: 2,
      guest: { name: "Sam", consent: "unknown" },
    });
  });

  it("edits consent, rating and note from the row menu", async () => {
    const { api, user } = setup(reservation({ rating: 3, commentary: "Window" }), {
      "POST /v1/venues/v1/reservations/r1/modify": { body: reservation() },
    });
    await openRowMenu(user);

    await user.click(await screen.findByRole("menuitem", { name: "Edit reservation" }));
    await user.clear(await screen.findByLabelText("Staff note"));
    await user.type(screen.getByLabelText("Staff note"), "Quiet table");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].path).toBe("/v1/venues/v1/reservations/r1/modify");
    expect(api.writes()[0].body).toEqual({
      date: "2026-11-20",
      time: "20:30",
      partySize: 2,
      guest: { name: "Jane Doe", consent: "unknown" },
      rating: 3,
      commentary: "Quiet table",
    });
  });
});

describe("AgendaView table assignment", () => {
  afterEach(resetApiMocks);

  function setupTables(reservations: Reservation[], extra: Parameters<typeof mockApi>[0] = {}) {
    const api = mockApi({
      [AGENDA]: () => ({ body: { reservations } }),
      [TABLES_ROUTE]: () => ({ body: { tables: TABLES } }),
      ...extra,
    });
    renderWithApp(<AgendaView venueId="v1" />);
    return { api, user: userEvent.setup() };
  }

  const party4 = () => reservation({ partySize: 4, guest: { name: "Ana", consent: "unknown" } });

  it("marks a booking without tables as needing one and names the tables of one that has them", async () => {
    setupTables([
      party4(),
      reservation({
        id: "r2",
        time: "21:00",
        guest: { name: "Luis", consent: "unknown" },
        tables: ["t2"],
      }),
    ]);

    expect(await screen.findByText("Needs a table")).toBeInTheDocument();
    expect(await screen.findByText("Table 2")).toBeInTheDocument();
  });

  it("assigns the chosen tables through modify", async () => {
    const { api, user } = setupTables([party4()], {
      [MODIFY]: { body: reservation({ tables: ["t2"] }) },
    });

    await openRowMenu(user, "Ana");
    await user.click(await screen.findByRole("menuitem", { name: "Assign tables" }));
    await user.click(await screen.findByRole("button", { name: /^Table 2,/ }));
    expect(screen.getByRole("button", { name: /^Table 2,.*Selected$/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Save tables" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].path).toBe("/v1/venues/v1/reservations/r1/modify");
    expect(api.writes()[0].body).toEqual({ tables: ["t2"] });
  });

  it("does not call the API when the selected tables seat fewer guests than the party", async () => {
    const { api, user } = setupTables([party4()]);

    await openRowMenu(user, "Ana");
    await user.click(await screen.findByRole("menuitem", { name: "Assign tables" }));
    await user.click(await screen.findByRole("button", { name: /^Table 1,/ }));
    await user.click(screen.getByRole("button", { name: "Save tables" }));

    expect(screen.getByText("Table 1 · 2 seats, not enough for 4 guests")).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it.each([
    ["slot_taken", "One of those tables is already taken at that time. Pick another table."],
    ["no_suitable_table", "No free table fits this party at that time. Try another time."],
  ])("shows a clear message for %s", async (code, message) => {
    const { user } = setupTables([party4()], {
      [MODIFY]: { status: 409, body: { code, message: code } },
    });

    await openRowMenu(user, "Ana");
    await user.click(await screen.findByRole("menuitem", { name: "Assign tables" }));
    await user.click(await screen.findByRole("button", { name: /^Table 2,/ }));
    await user.click(screen.getByRole("button", { name: "Save tables" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("opens the assign dialog when seating fails with table_required", async () => {
    const { user } = setupTables([party4()], {
      [STATUS]: { status: 409, body: { code: "table_required", message: "table_required" } },
    });

    await openRowMenu(user, "Ana");
    await user.click(await screen.findByRole("menuitem", { name: "Seat" }));

    expect(await screen.findByText("Assign a table first.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Assign tables" })).toBeInTheDocument();
  });

  it("shows the friendly message for a refused status change when seating", async () => {
    const { user } = setupTables([party4()], {
      [STATUS]: { status: 409, body: { code: "invalid_transition", message: "x" } },
    });

    await openRowMenu(user, "Ana");
    await user.click(await screen.findByRole("menuitem", { name: "Seat" }));

    expect(await screen.findByText("This reservation can't change to that status. Check its current status first.")).toBeInTheDocument();
  });
});

describe("AgendaView overview", () => {
  afterEach(resetApiMocks);

  const reservations = [
    reservation({ id: "a", time: "13:00", service: "lunch", partySize: 2, tables: ["t1"], guest: { name: "Ana", consent: "unknown" } }),
    reservation({ id: "b", time: "20:30", service: "dinner", partySize: 4, guest: { name: "Beto", consent: "unknown" } }),
    reservation({ id: "c", time: "21:00", service: "dinner", partySize: 3, status: "cancelled", guest: { name: "Cris", consent: "unknown" } }),
  ];

  function setupDay() {
    const api = mockApi({
      [AGENDA]: () => ({ body: { reservations } }),
      [TABLES_ROUTE]: () => ({ body: { tables: TABLES } }),
    });
    renderWithApp(<AgendaView venueId="v1" />);
    return { api, user: userEvent.setup() };
  }

  it("summarizes the day without counting cancelled bookings", async () => {
    setupDay();
    await screen.findByText("Ana");
    const filters = within(screen.getByTestId("agenda-filters"));
    const count = (label: string) => filters.getByText(label).nextElementSibling;
    expect(count("All")).toHaveTextContent("2");
    expect(count("Arriving")).toHaveTextContent("2");
    expect(count("Needs table")).toHaveTextContent("1");
    // A party without a table is work to do, told in amber like its row; red is kept for clashes.
    expect(screen.getByRole("button", { name: /^Needs table/ })).toHaveAttribute("data-tone", "warning");
    expect(screen.getByTestId("agenda-summary")).toHaveTextContent("2 reservations · 6 guests");
  });

  it("narrows the list with a tap on a count, and back with a second tap", async () => {
    const { user } = setupDay();
    await screen.findByText("Ana");
    await user.click(screen.getByRole("button", { name: /^Needs table/ }));
    expect(screen.getByText("Beto")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    expect(screen.queryByText("Cris")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Needs table/ }));
    expect(screen.getByText("Ana")).toBeInTheDocument();
  });

  it("folds the cancelled bookings under the day's list, one tap away, and opens them for a search", async () => {
    const { user } = setupDay();
    await screen.findByText("Ana");
    expect(screen.queryByText("Cris")).not.toBeInTheDocument();
    const fold = screen.getByRole("button", { name: "1 cancelled or no-show" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    await user.click(fold);
    expect(screen.getByText("Cris")).toBeInTheDocument();
    await user.click(fold);
    expect(screen.queryByText("Cris")).not.toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "Find a guest, contact or table" }), "cri");
    expect(screen.getByText("Cris")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("opens the cancelled bookings when they are all the day has, and a tap still folds them", async () => {
    mockApi({
      [AGENDA]: () => ({ body: { reservations: reservations.filter((r) => r.status === "cancelled") } }),
      [TABLES_ROUTE]: () => ({ body: { tables: TABLES } }),
    });
    renderWithApp(<AgendaView venueId="v1" />);
    const user = userEvent.setup();
    expect(await screen.findByText("Cris")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1 cancelled or no-show" }));
    expect(screen.queryByText("Cris")).not.toBeInTheDocument();
  });

  it("finds a reservation by guest or by table, and says when nothing matches", async () => {
    const { user } = setupDay();
    await screen.findByText("Ana");
    const search = screen.getByRole("searchbox", { name: "Find a guest, contact or table" });
    await user.type(search, "bet");
    expect(screen.getByText("Beto")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.getByText("No reservations match.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all reservations" }));
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(search).toHaveValue("");
  });

  it("groups the bookings by service", async () => {
    setupDay();
    await screen.findByText("Ana");
    expect(screen.getByRole("heading", { name: "lunch" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "dinner" })).toBeInTheDocument();
  });

  it("moves between days and offers a way back to today", async () => {
    const { api, user } = setupDay();
    await screen.findByText("Ana");
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next day" }));
    expect(await screen.findByRole("button", { name: "Today" })).toBeInTheDocument();
    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/agenda").length).toBeGreaterThan(1));
    await user.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument());
  });

  describe("a party whose table the floor layout does not offer", () => {
    const party = reservation({ tables: ["t1"] });
    const routes = {
      [TABLES_ROUTE]: { body: { tables: TABLES } },
      "GET /v1/venues/v1/layouts": { body: {
        layouts: [], schedules: [], extraTables: [], choices: [],
        needTable: [{ date: party.date, parties: [{ id: "r1", time: "20:30", guestName: "Jane Doe", partySize: 2, tables: ["t1"] }] }],
      } },
    };

    it("says so on its row and opens the tables from there", async () => {
      const { user } = setup(party, routes);
      await user.click(await screen.findByRole("button", { name: "Needs a new table. Change the tables of Jane Doe" }));
      expect(await screen.findByRole("dialog")).toHaveTextContent("Jane Doe");
    });

    it("only says so to someone who cannot change it", async () => {
      mockApi({ [AGENDA]: { body: { reservations: [party] } }, ...routes });
      renderWithApp(
        <NavigationProvider value={{ role: "read", goTo: () => {} }}>
          <AgendaView venueId="v1" />
        </NavigationProvider>,
      );
      expect(await screen.findByText("Needs a new table")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Needs a new table\./ })).not.toBeInTheDocument();
    });
  });
});
