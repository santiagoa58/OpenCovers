import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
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
  await user.click(await screen.findByRole("button", { name: "Pick tables" }));
  await screen.findByRole("button", { name: /^Table 1, 2 seats, / });
}

const table = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}, `) });

/** The live floor, whose clock moves on while the form is open. */
let tick = () => {};
function LiveFloor() {
  const [time, setTime] = useState("20:30");
  tick = () => setTime("20:31");
  return <NewReservationDialog venueId="v1" date="2026-11-20" time={time} partySize={2} open onOpenChange={() => {}} />;
}

describe("NewReservationDialog", () => {
  afterEach(() => {
    resetApiMocks();
  });

  it("books with a time and a party size alone and leaves the table to the engine", async () => {
    const { api, onOpenChange, user } = setup({ [CREATE]: { body: { id: "r1", tables: ["t2"] } } });
    expect(await screen.findByRole("button", { name: "Choose for me" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("reservation-auto-table")).toHaveTextContent("A free table is chosen for you.");
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await submit(user);

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [req] = api.calls("POST", CREATE_PATH);
    expect(req.body).toEqual({ date: "2026-11-20", time: "20:30", partySize: 3, guest: {} });
    expect(req.headers["Idempotency-Key"]).toBeTruthy();
    // The table the engine chose is named, so the host knows where the party goes.
    expect(await screen.findByText("Reservation created at Table 2")).toBeInTheDocument();
  });

  it("sends the party size as a number with date, time, guest, note and the picked tables", async () => {
    const { api, onOpenChange, user } = setup();
    await pickTables(user);
    await user.click(table("Table 2"));
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await user.type(screen.getByLabelText("Guest name"), "Jane Doe");
    await user.type(screen.getByLabelText("Contact"), "jane@example.com");
    await user.click(screen.getByRole("button", { name: "Add a note" }));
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
    expect(await screen.findByText("Reservation created")).toBeInTheDocument();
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
    await user.click(await screen.findByRole("button", { name: "Add a note" }));
    expect(screen.getByLabelText("Staff note")).toHaveAttribute("maxlength", "500");
    expect(
      screen.getByText("Optional instructions for staff, up to 500 characters. Do not include sensitive personal or health information."),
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
    await user.click(await screen.findByRole("button", { name: "Pick tables" }));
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

    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("Table 1 · 2 seats: not enough for 5 guests");
    expect(screen.getByTestId("table-picker-summary")).toHaveAttribute("role", "alert");
    expect(api.writes()).toHaveLength(0);
  });

  it("asks for a table when the host picks tables and chooses none, and sends nothing", async () => {
    const { api, user } = setup();
    await pickTables(user);
    await submit(user);

    expect(await screen.findByText("Select at least one table.")).toBeInTheDocument();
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

    expect(await screen.findByText("Party size is required.")).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it("rejects a party of zero before calling the server", async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole("radio", { name: "9 guests or more" }));
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    await user.clear(field);
    await user.type(field, "0");
    await submit(user);

    expect(await screen.findByText("At least one guest.")).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it("tells the host when the venue has no tables yet", async () => {
    setup({}, []);
    expect(await screen.findByText("This venue has no tables yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pick tables" })).not.toBeInTheDocument();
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

  it("offers the day's times as one list, marks a full one and proposes the nearest free time", async () => {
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
    expect(time).toHaveValue("20:30");
    expect(screen.getByText("20:30 is full for 2 guests.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use 20:45" }));
    expect(time).toHaveValue("20:45");
    expect(screen.queryByText("20:30 is full for 2 guests.")).not.toBeInTheDocument();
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

  it.each([
    ["slot_taken", "Time conflict: a selected table is already reserved during this 120-minute seating window. Choose another table or arrival time."],
    ["outside_hours", "That time is outside the venue's opening hours."],
  ])(
    "shows the %s error and keeps the dialog open",
    async (code, text) => {
      const { onOpenChange, user } = setup({ [CREATE]: { status: 409, body: { code } } });
      await pickTables(user);
      await user.click(table("Table 1"));
      await submit(user);

      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(screen.getByRole("button", { name: "Book table" })).toBeEnabled();
    },
  );

  it("says that no table is left when the engine finds none for a booking it was to choose", async () => {
    const { onOpenChange, user } = setup({ [CREATE]: { status: 409, body: { code: "no_suitable_table" } } });
    await screen.findByRole("button", { name: "Choose for me" });
    await submit(user);
    expect(await screen.findByText("No free table seats 2 guests at 20:30 any more. Try another time, or pick the tables yourself.")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("preselects a table chosen directly from the floor and preserves the arrival time", async () => {
    const { api, user } = setup({}, TABLES, 2, "t2");
    await waitFor(() => expect(screen.getByRole("button", { name: "Table 2, 4 seats, Selected" })).toHaveAttribute("aria-pressed", "true"));
    expect(screen.getByRole("button", { name: "Pick tables" })).toHaveAttribute("aria-pressed", "true");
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
    renderWithApp(<LiveFloor />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Guest name"), "Ana Souza");
    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    act(() => tick());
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
    expect(await screen.findByText(/Time conflict/)).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("reservation-conflict-summary")).toHaveTextContent("1 hour 30 minutes");
    expect(api.writes()).toHaveLength(0);
  });
});
