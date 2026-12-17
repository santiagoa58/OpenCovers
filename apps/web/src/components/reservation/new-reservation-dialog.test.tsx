import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { NavigationProvider } from "@/components/layout/navigation";
import { LiveFloor } from "@/test/live-floor-harness";
import { NewReservationDialog } from "./new-reservation-dialog";

const TABLES = [
  { id: "t1", name: "Table 1", seats: 2, zone: "main", shape: "round", posX: 0, posY: 0, rotation: 0 },
  { id: "t2", name: "Table 2", seats: 4, zone: "main", shape: "round", posX: 0, posY: 0, rotation: 0 },
];
const CREATE = "POST /v1/venues/v1/reservations";
const CREATE_PATH = "/v1/venues/v1/reservations";
const DAY = "GET /v1/venues/v1/availability";

function setup(
  extra: Parameters<typeof mockApi>[0] = {},
  tables: typeof TABLES = TABLES,
  partySize = 2,
  initialTableId?: string,
  time = "20:30",
) {
  const api = mockApi({
    "GET /v1/venues/v1/tables": { body: { tables } },
    "GET /v1/venues/v1/tables/availability": { body: { tables: tables.map((t) => ({ id: t.id, available: true })) } },
    [CREATE]: { body: { id: "r1" } },
    ...extra,
  });
  const onOpenChange = vi.fn();
  renderWithApp(
    <NewReservationDialog
      venueId="v1"
      date="2026-11-20"
      time={time}
      partySize={partySize}
      open
      initialTableId={initialTableId}
      onOpenChange={onOpenChange}
    />,
  );
  return { api, onOpenChange, user: userEvent.setup() };
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Book table" }));
}

/** Leave "Choose for me" and wait for the tables. */
async function pickTables(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("radio", { name: "Pick tables" }));
  await screen.findByRole("button", { name: /^Table 1, 2 seats, / });
}

const table = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}, `) });

/** The alert about the whole form, above its buttons; a message under one field is an alert too, so it is found by what it is. */
const formAlert = () => document.querySelector<HTMLElement>("[data-slot=inline-alert]");
async function refused() {
  await waitFor(() => expect(formAlert()).not.toBeNull());
  return formAlert() as HTMLElement;
}

describe("NewReservationDialog", () => {
  afterEach(() => {
    resetApiMocks();
  });

  it("books with a time and a party size alone and leaves the table to the engine", async () => {
    const { api, onOpenChange, user } = setup({ [CREATE]: { body: { id: "r1", tables: ["t2"] } } });
    expect(await screen.findByRole("radio", { name: "Choose for me" })).toBeChecked();
    expect(screen.getByTestId("reservation-auto-table")).toHaveTextContent("A free table is chosen for you.");
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await submit(user);

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [req] = api.calls("POST", CREATE_PATH);
    expect(req.body).toEqual({ date: "2026-11-20", time: "20:30", partySize: 3, guest: {} });
    expect(req.headers["Idempotency-Key"]).toBeTruthy();
    // The table the engine chose is named, so the host knows where the party goes.
    expect(await screen.findByText("Reservation booked at Table 2")).toBeInTheDocument();
  });

  it("sends the party size as a number with date, time, guest, note and the picked tables", async () => {
    const { api, onOpenChange, user } = setup();
    await pickTables(user);
    await user.click(table("Table 2"));
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await user.type(screen.getByLabelText("Guest name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email or phone"), "jane@example.com");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    await user.type(screen.getByLabelText("Staff note"), "Anniversary");
    await submit(user);

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [req] = api.calls("POST", CREATE_PATH);
    expect(req.body).toEqual({
      date: "2026-11-20",
      time: "20:30",
      partySize: 3,
      tables: ["t2"],
      guest: { name: "Jane Doe", contact: "jane@example.com" },
      commentary: "Anniversary",
    });
    expect(typeof (req.body as { partySize: unknown }).partySize).toBe("number");
    expect(await screen.findByText("Reservation booked")).toBeInTheDocument();
  });

  it("sends the prefilled party size as a number when the host does not touch it", async () => {
    const { api, user } = setup({}, TABLES, 2);
    await pickTables(user);
    await user.click(table("Table 1"));
    await submit(user);

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    const body = api.writes()[0].body as { partySize: unknown; commentary?: string };
    expect(body.partySize).toBe(2);
    expect(body.commentary).toBeUndefined();
  });

  it("names every table with its seats and its state, never a bare number", async () => {
    const { user } = setup();
    await pickTables(user);
    expect(screen.getByRole("button", { name: "Table 1, 2 seats, Free" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Table 2, 4 seats, Free" })).toBeInTheDocument();
    await user.click(table("Table 1"));
    expect(screen.getByRole("button", { name: "Table 1, 2 seats, Selected" })).toHaveAttribute("aria-pressed", "true");
  });

  it("joins tables for a party no single table seats, and sums their seats", async () => {
    const { api, user } = setup({}, TABLES, 6);
    await pickTables(user);
    await user.click(table("Table 1"));
    await user.click(table("Table 2"));
    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("Table 1 + Table 2 · 6 seats together");
    await submit(user);

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 6, tables: ["t1", "t2"] });
  });

  it("gives a party of two one table: a tap on another table switches to it", async () => {
    const { api, user } = setup();
    await pickTables(user);
    await user.click(table("Table 1"));
    await user.click(table("Table 2"));
    expect(table("Table 1")).toHaveAttribute("aria-pressed", "false");
    expect(table("Table 2")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("table-picker-summary")).not.toBeInTheDocument();
    await submit(user);

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 2, tables: ["t2"] });
  });

  it("lets go of the joined table when the party shrinks to what the first one seats", async () => {
    const { api, user } = setup({}, TABLES, 6);
    await pickTables(user);
    await user.click(table("Table 1"));
    await user.click(table("Table 2"));
    await user.click(screen.getByRole("radio", { name: "2 guests" }));
    expect(table("Table 1")).toHaveAttribute("aria-pressed", "true");
    expect(table("Table 2")).toHaveAttribute("aria-pressed", "false");
    await submit(user);

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 2, tables: ["t1"] });
  });

  it("offers the best fit in one tap: the smallest free table that seats the party", async () => {
    const { user } = setup({}, TABLES, 3);
    await pickTables(user);
    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("Pick a table for 3 guests");
    await user.click(screen.getByRole("button", { name: "Best fit: Table 2" }));
    // One table that fits says it on its own card; the line above the grid has nothing to add.
    expect(screen.getByRole("button", { name: "Table 2, 4 seats, Selected" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("table-picker-summary")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Best fit/ })).not.toBeInTheDocument();
  });

  it("keeps the note behind a button, limits it to 500 characters and warns about health data", async () => {
    const { user } = setup();
    expect(screen.queryByLabelText("Staff note")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Add note" }));
    expect(screen.getByLabelText("Staff note")).toHaveAttribute("maxlength", "500");
    expect(
      screen.getByText("Up to 500 characters. Don't include health or other sensitive personal details."),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("Staff note"), "x".repeat(520));
    expect((screen.getByLabelText("Staff note") as HTMLTextAreaElement).value).toHaveLength(500);
  });

  it("shows taken tables with the time they free up and does not let them be chosen", async () => {
    const { user } = setup({
      "GET /v1/venues/v1/tables/availability": { body: { tables: [
        { id: "t1", available: false, reservedBy: "Booked Guest", reservedUntil: "21:00" },
        { id: "t2", available: true },
      ] } },
    });
    await user.click(await screen.findByRole("radio", { name: "Pick tables" }));
    const taken = await screen.findByRole("button", { name: "Table 1, 2 seats, Taken until 21:00" });
    expect(taken).toBeDisabled();
    expect(screen.getByRole("button", { name: "Table 2, 4 seats, Free" })).toBeEnabled();
    await user.click(table("Table 2"));
    expect(screen.getByRole("button", { name: "Table 2, 4 seats, Selected" })).toHaveAttribute("aria-pressed", "true");
  });

  it("does not require a guest name or contact", async () => {
    const { api, user } = setup();
    await pickTables(user);
    await user.click(table("Table 1"));
    await submit(user);

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect((api.writes()[0].body as { guest: unknown }).guest).toEqual({});
  });

  it("refuses a party larger than the picked tables, says so next to them and sends nothing", async () => {
    const { api, user } = setup();
    await pickTables(user);
    await user.click(table("Table 1"));
    await user.click(screen.getByRole("radio", { name: "5 guests" }));
    await submit(user);

    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("Table 1 · 2 seats, not enough for 5 guests");
    expect(screen.getByTestId("table-picker-summary")).toHaveAttribute("role", "alert");
    expect(await refused()).toHaveTextContent("The tables are too small");
    expect(api.writes()).toHaveLength(0);
  });

  it("asks for a table when the host picks tables and chooses none, and sends nothing", async () => {
    const { api, user } = setup();
    await pickTables(user);
    await submit(user);

    expect(await screen.findByText("Pick at least one table.")).toBeInTheDocument();
    // "Book table" never does nothing without a word: what is missing is said above it too, with the ways on.
    const alert = await refused();
    expect(alert).toHaveTextContent("No table picked yet");
    expect(alert).toHaveTextContent("Pick a table for 2 guests, or let one be chosen for you.");
    expect(within(alert).getByRole("button", { name: "Pick a table" })).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Choose for me" })).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it("opens a number field for a party over eight and rejects it empty before calling the server", async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole("radio", { name: "9 guests or more" }));
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    expect(field).toHaveValue(9);
    await user.click(screen.getByRole("button", { name: "One guest more" }));
    expect(field).toHaveValue(10);
    await user.clear(field);
    await submit(user);

    // Said under the field and again above the buttons, where the tap was made.
    const alert = await refused();
    expect(alert).toHaveTextContent("How many guests?");
    expect(alert).toHaveTextContent("Enter the party size.");
    expect(screen.getAllByText("Enter the party size.")).toHaveLength(2);
    expect(api.writes()).toHaveLength(0);
  });

  it("rejects a party of zero before calling the server", async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole("radio", { name: "9 guests or more" }));
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    await user.clear(field);
    await user.type(field, "0");
    await submit(user);

    expect(await refused()).toHaveTextContent("Enter at least 1 guest.");
    expect(within(await refused()).getByRole("button", { name: "Change party size" })).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it("tells the host when the venue has no tables yet", async () => {
    setup({}, []);
    expect(await screen.findByText("No tables yet. Add them in Settings.")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Pick tables" })).not.toBeInTheDocument();
  });

  it("warns before booking when no free table seats the party", async () => {
    setup({
      "GET /v1/venues/v1/tables/availability": { body: { tables: [
        { id: "t1", available: false, reservedUntil: "21:00" },
        { id: "t2", available: false, reservedUntil: "22:00" },
      ] } },
    });
    await waitFor(() =>
      expect(screen.getByTestId("reservation-auto-table")).toHaveTextContent("No free table seats 2 guests at 20:30."),
    );
  });

  it("opens on the next free time, offers the day's times as one list, marks a full one and proposes the nearest free time", async () => {
    const { user } = setup({
      [DAY]: { body: { availability: {
        lunch: [{ time: "13:00", available: true, type: "standard" }],
        dinner: [
          { time: "20:15", available: true, type: "standard" },
          { time: "20:30", available: false, type: "standard" },
          { time: "20:45", available: true, type: "standard" },
        ],
      } } },
    });
    const time = await screen.findByRole("combobox", { name: "Time" });
    await screen.findByRole("option", { name: "20:30 · full" });
    expect(screen.getByRole("group", { name: "Lunch" })).toBeInTheDocument();
    // It opened on a full time, so it starts on the next free one; a full time the host picks stays, with the way out.
    await waitFor(() => expect(time).toHaveValue("20:45"));
    await user.selectOptions(time, "20:30");
    expect(time).toHaveValue("20:30");
    expect(screen.getByText("20:30 is full for 2 guests.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use 20:45" }));
    expect(time).toHaveValue("20:45");
    expect(screen.queryByText("20:30 is full for 2 guests.")).not.toBeInTheDocument();
  });

  it("suggests no free time for a party no single table seats, however many tables could be joined", async () => {
    const { user } = setup({
      [DAY]: { body: { availability: { dinner: [
        { time: "20:30", available: false, type: "standard" },
        { time: "20:45", available: true, type: "standard" },
      ] } } },
    }, TABLES, 12);
    const time = await screen.findByRole("combobox", { name: "Time" });
    await waitFor(() => expect(screen.getByTestId("reservation-auto-table")).toHaveTextContent("No free table seats 12 guests at 20:30."));
    // The day counts joined tables, but a staff booking joins nothing: no time is offered as free, none is moved to.
    expect(time).toHaveValue("20:30");
    expect(screen.queryByRole("button", { name: "Use 20:45" })).not.toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "20:45 · full" })).toBeInTheDocument();
    await user.selectOptions(time, "20:45");
    expect(screen.queryByRole("button", { name: /^Use / })).not.toBeInTheDocument();
  });

  it("moves a time that is not one of the venue's slots to the next free slot, until the host picks one", async () => {
    setup({
      [DAY]: { body: { availability: { dinner: [
        { time: "20:30", available: false, type: "standard" },
        { time: "20:45", available: true, type: "standard" },
      ] } } },
    }, TABLES, 2, undefined, "20:32");
    const time = await screen.findByRole("combobox", { name: "Time" });
    await waitFor(() => expect(time).toHaveValue("20:45"));
    expect(screen.getByTestId("reservation-summary")).toHaveTextContent("Friday, November 20 at 20:45 · 2 guests · table held 2 hours");
  });

  it("explains a table the engine found taken inside the form, with the ways out, until something changes", async () => {
    const { onOpenChange, user } = setup({ [CREATE]: { status: 409, body: { code: "slot_taken" } } });
    await pickTables(user);
    await user.click(table("Table 1"));
    await submit(user);

    const alert = await refused();
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveAttribute("data-tone", "error");
    expect(alert).toHaveTextContent("That table is taken");
    expect(alert).toHaveTextContent("Another party has a table you picked during the visit, 2 hours from arrival.");
    // It sits in the form, right above its buttons, and no passing message stands in for it.
    const footer = document.querySelector("[data-slot=sticky-footer]") as HTMLElement;
    expect(alert.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(footer.closest("form")).toContainElement(alert);
    expect(document.querySelector("[data-sonner-toast]")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Book table" })).toBeEnabled();

    // "Pick a table" hands over a table that is not chosen yet, and the alert stays until one is.
    await user.click(within(alert).getByRole("button", { name: "Pick a table" }));
    expect(table("Table 2")).toHaveFocus();
    expect(formAlert()).not.toBeNull();
    await user.click(table("Table 2"));
    expect(formAlert()).toBeNull();
  });

  it("lets the engine choose instead, straight from the alert", async () => {
    const { user } = setup({ [CREATE]: { status: 409, body: { code: "slot_taken" } } });
    await pickTables(user);
    await user.click(table("Table 1"));
    await submit(user);

    await user.click(within(await refused()).getByRole("button", { name: "Choose for me" }));

    expect(formAlert()).toBeNull();
    expect(await screen.findByTestId("reservation-auto-table")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Choose for me" })).toBeChecked();
  });

  it.each([
    ["outside_hours", "Outside opening hours", "That time is outside your opening hours.", "Pick another time", "Time"],
    ["lead_time_violation", "Too soon", null, "Pick another time", "Time"],
    ["date_blocked", "Closed on that date", null, "Pick another date", "Date"],
    ["beyond_booking_horizon", "Too far ahead", null, "Pick another date", "Date"],
  ])("explains a %s refusal and leads to the field that fixes it", async (code, title, reason, way, field) => {
    const { onOpenChange, user } = setup({ [CREATE]: { status: 422, body: { code } } });
    await screen.findByRole("radio", { name: "Choose for me" });
    await submit(user);

    const alert = await refused();
    expect(alert).toHaveTextContent(title);
    if (reason) expect(alert).toHaveTextContent(reason);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    await user.click(within(alert).getByRole("button", { name: way }));
    expect(screen.getByLabelText(field)).toHaveFocus();
    // Looking at the field changes nothing yet, so the reason is still there to read.
    expect(formAlert()).not.toBeNull();
  });

  it("names a party the venue does not take and leads to the party size", async () => {
    const { user } = setup({ [CREATE]: { status: 422, body: { code: "party_size_too_large" } } });
    await screen.findByRole("radio", { name: "Choose for me" });
    await submit(user);

    const alert = await refused();
    expect(alert).toHaveTextContent("The party is too large");
    await user.click(within(alert).getByRole("button", { name: "Change party size" }));
    expect(screen.getByRole("radio", { name: "2 guests" })).toHaveFocus();

    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    expect(formAlert()).toBeNull();
  });

  it("says nothing was saved when the server gives no reason it knows", async () => {
    const { onOpenChange, user } = setup({ [CREATE]: { status: 500, body: { code: "something_new" } } });
    await screen.findByRole("radio", { name: "Choose for me" });
    await submit(user);

    const alert = await refused();
    expect(alert).toHaveTextContent("Couldn't book the table");
    expect(alert).toHaveTextContent("Nothing was saved. Try again in a moment.");
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("does not promise a table when only joined tables would seat the party: a booking gets one table", async () => {
    setup({}, TABLES, 6);
    expect(await screen.findByTestId("reservation-auto-table")).toHaveTextContent("No free table seats 6 guests at 20:30.");
  });

  it("does not say again what the form already said when no table was free before booking", async () => {
    const { user } = setup({
      "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map((t) => ({ id: t.id, available: false })) } },
      [CREATE]: { status: 409, body: { code: "no_suitable_table" } },
    });
    expect(await screen.findByTestId("reservation-auto-table")).toHaveTextContent("No free table seats 2 guests at 20:30.");
    await submit(user);
    const alert = await refused();
    expect(alert).toHaveTextContent("No free table at 20:30");
    expect(within(alert).getByRole("button", { name: "Pick another time" })).toBeInTheDocument();
    // Once is enough: the box above the guest already says no table seats them.
    expect(screen.getAllByText(/No free table seats 2 guests at 20:30/)).toHaveLength(1);
  });

  it("says that no table is left when the engine finds none for a booking it was to choose", async () => {
    const { onOpenChange, user } = setup({ [CREATE]: { status: 409, body: { code: "no_suitable_table" } } });
    await screen.findByRole("radio", { name: "Choose for me" });
    await submit(user);
    const alert = await refused();
    expect(alert).toHaveTextContent("No free table at 20:30");
    expect(alert).toHaveTextContent("No free table seats 2 guests at 20:30 any more. Try another time, or pick the tables yourself.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    // The second way out opens the picker, and with it the alert has done its work.
    expect(within(alert).getByRole("button", { name: "Pick another time" })).toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Pick tables" }));
    expect(await screen.findByRole("button", { name: /^Table 1, 2 seats, / })).toBeInTheDocument();
    expect(formAlert()).toBeNull();
  });

  describe("the way to every free time", () => {
    function inDashboard(freeTimesLink?: boolean) {
      mockApi({
        "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
        "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map((t) => ({ id: t.id, available: true })) } },
      });
      const openFreeTimes = vi.fn();
      const onOpenChange = vi.fn();
      renderWithApp(
        <NavigationProvider value={{ goTo: vi.fn(), openFreeTimes, role: "write" }}>
          <NewReservationDialog venueId="v1" date="2026-11-20" time="20:30" partySize={2} open onOpenChange={onOpenChange} freeTimesLink={freeTimesLink} />
        </NavigationProvider>,
      );
      return { openFreeTimes, onOpenChange, user: userEvent.setup() };
    }

    it("closes the form and opens the free times of the same day for the same party", async () => {
      const { openFreeTimes, onOpenChange, user } = inDashboard();
      await user.click(await screen.findByRole("radio", { name: "4 guests" }));

      await user.click(screen.getByRole("button", { name: "See all free times" }));

      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(openFreeTimes).toHaveBeenCalledExactlyOnceWith({ date: "2026-11-20", partySize: 4 });
    });

    it("is not offered outside the dashboard, where there is nowhere to go", async () => {
      setup();
      await screen.findByRole("radio", { name: "Choose for me" });
      expect(screen.queryByRole("button", { name: "See all free times" })).not.toBeInTheDocument();
    });

    it("is left out when the form was opened from the free times", async () => {
      inDashboard(false);
      await screen.findByRole("radio", { name: "Choose for me" });
      expect(screen.queryByRole("button", { name: "See all free times" })).not.toBeInTheDocument();
    });
  });

  describe("a day nothing can be booked on", () => {
    function closed(services: unknown[], role: "admin" | "write") {
      const api = mockApi({
        "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
        "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map((t) => ({ id: t.id, available: true })) } },
        [DAY]: { body: { availability: {} } },
        "GET /v1/venues/v1/services": { body: { services } },
      });
      renderWithApp(
        <NavigationProvider value={{ goTo: vi.fn(), openFreeTimes: vi.fn(), role }}>
          <NewReservationDialog venueId="v1" date="2026-11-20" time="20:30" partySize={2} open onOpenChange={vi.fn()} />
        </NavigationProvider>,
      );
      return { api, user: userEvent.setup() };
    }

    it("says the venue has no opening hours, lets an admin add them there and holds the booking back", async () => {
      const { user } = closed([], "admin");

      expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Book table" })).toBeDisabled();
      // A list of free times would be empty, so the way to it is not offered.
      expect(screen.queryByRole("button", { name: "See all free times" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Add opening hours" }));
      expect(await screen.findByText("Opens")).toBeInTheDocument();
    });

    it("tells someone who cannot add opening hours who can", async () => {
      closed([], "write");
      expect(await screen.findByText("Nothing can be booked until an admin adds the opening hours.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
    });

    it("says the day is closed when the venue opens on other days", async () => {
      closed([{ id: "s1", name: "dinner", startTime: "19:00", endTime: "23:00", daysOfWeek: [6] }], "admin");
      expect(await screen.findByText("Closed this day")).toBeInTheDocument();
      expect(screen.queryByText("No opening hours yet")).not.toBeInTheDocument();
    });
  });

  it("preselects a table chosen directly from the floor and preserves the arrival time", async () => {
    const { api, user } = setup({}, TABLES, 2, "t2");
    await waitFor(() => expect(screen.getByRole("button", { name: "Table 2, 4 seats, Selected" })).toHaveAttribute("aria-pressed", "true"));
    expect(screen.getByRole("radio", { name: "Pick tables" })).toBeChecked();
    expect(screen.getByTestId("reservation-summary")).toHaveTextContent("Friday, November 20 at 20:30 · 2 guests · table held 2 hours");
    await submit(user);
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ time: "20:30", tables: ["t2"] });
  });

  it("keeps what the host typed when the floor's clock moves on while the form is open", async () => {
    mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
      "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map((t) => ({ id: t.id, available: true })) } },
    });
    const tick = { current: () => {} };
    renderWithApp(<LiveFloor tick={tick} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Guest name"), "Ana Souza");
    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    act(() => tick.current());
    expect(screen.getByLabelText("Guest name")).toHaveValue("Ana Souza");
    expect(screen.getByRole("radio", { name: "4 guests" })).toBeChecked();
    expect(screen.getByTestId("reservation-summary")).toHaveTextContent("at 20:30 · 4 guests");
  });

  it("shows a clear conflict if a preselected floor table is unavailable during the seating window", async () => {
    const { api } = setup({
      "GET /v1/venues/v1/config": { body: { turnTimes: [{ upTo: 1000, minutes: 90 }] } },
      "GET /v1/venues/v1/tables/availability": { body: { tables: [
        { id: "t1", available: false, reservedUntil: "21:30" },
        { id: "t2", available: true },
      ] } },
    }, TABLES, 2, "t1");
    expect(await screen.findByText(/isn't free for the whole 90-minute visit/)).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("reservation-conflict-summary")).toHaveTextContent("1 hour 30 minutes");
    expect(api.writes()).toHaveLength(0);
  });

  it("stops at a table the floor layout closes and says until when, before it is sent", async () => {
    const { api, user } = setup(
      { "GET /v1/venues/v1/tables/availability": { body: { tables: [
        { id: "t1", available: false, unavailable: { reason: "closed", until: "23:30" } },
        { id: "t2", available: true },
      ] } } },
      TABLES, 2, "t1",
    );
    expect(await screen.findByRole("button", { name: "Table 1, 2 seats, Closed until 23:30" })).toBeInTheDocument();
    await submit(user);
    expect(await refused()).toHaveTextContent("Table 1 is closed until 23:30.");
    expect(api.calls("POST", CREATE_PATH)).toHaveLength(0);
  });

  it("books every table of a join", async () => {
    const joined = { tables: ["t1", "t2"], seats: 6 };
    const { api, user } = setup({
      "GET /v1/venues/v1/tables/availability": { body: { tables: ["t1", "t2"].map((id) => ({ id, available: true, joined })) } },
    }, TABLES, 6);
    await user.click(await screen.findByRole("radio", { name: "Pick tables" }));
    const join = await screen.findByRole("button", { name: /^Table 1 \+ Table 2, 6 seats, / });
    if (join.getAttribute("aria-pressed") === "false") await user.click(join);
    await submit(user);
    await waitFor(() => expect(api.calls("POST", CREATE_PATH)).toHaveLength(1));
    expect(api.calls("POST", CREATE_PATH)[0].body).toMatchObject({ partySize: 6, tables: ["t1", "t2"] });
  });
});
