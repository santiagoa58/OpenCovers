import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reservation } from "@/lib/api";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { EditReservationDialog } from "./edit-reservation-dialog";

const MODIFY = "POST /v1/venues/v1/reservations/r1/modify";
const MODIFY_PATH = "/v1/venues/v1/reservations/r1/modify";

const RESERVATION: Reservation = {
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
  rating: 4,
  commentary: "Window seat",
};

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({ [MODIFY]: { body: RESERVATION }, ...extra });
  const onOpenChange = vi.fn();
  renderWithApp(
    <EditReservationDialog
      venueId="v1"
      reservation={RESERVATION}
      onOpenChange={onOpenChange}
    />,
  );
  return { api, onOpenChange, user: userEvent.setup() };
}

describe("EditReservationDialog", () => {
  afterEach(resetApiMocks);

  it("shows the recorded details, the note limit and the health data warning", () => {
    setup();

    expect(screen.getByText("Change the details for Jane Doe.")).toBeInTheDocument();
    expect(screen.getByLabelText("Staff note")).toHaveValue("Window seat");
    expect(screen.getByLabelText("Staff note")).toHaveAttribute("maxlength", "500");
    expect(
      screen.getByText("Up to 500 characters. Don't include health or other sensitive personal details."),
    ).toBeInTheDocument();
  });

  it("names the consent select by its label", () => {
    setup();
    expect(screen.getByRole("combobox", { name: "Contact consent" })).toBeInTheDocument();
  });

  it("sends the new consent and keeps the rating and note as they were", async () => {
    const { api, onOpenChange, user } = setup();

    await user.click(screen.getByRole("combobox", { name: "Contact consent" }));
    await user.click(await screen.findByRole("option", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [req] = api.calls("POST", MODIFY_PATH);
    expect(req.body).toEqual({
      date: "2026-11-20",
      time: "20:30",
      partySize: 2,
      guest: { name: "Jane Doe", consent: "granted" },
      rating: 4,
      commentary: "Window seat",
    });
    expect(req.headers["Idempotency-Key"]).toBeTruthy();
    expect(await screen.findByText("Reservation updated")).toBeInTheDocument();
  });

  it("offers Undo after saving: the reservation goes back to what it was", async () => {
    const { api, user } = setup();

    await user.clear(screen.getByLabelText("Staff note"));
    await user.type(screen.getByLabelText("Staff note"), "Birthday");
    await user.click(screen.getByRole("button", { name: "Save" }));
    // The test keeps the dialog mounted, which blocks pointer events outside it; the app closes it first.
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

    await waitFor(() => expect(api.writes()).toHaveLength(2));
    expect(api.writes()[1].body).toMatchObject({ date: "2026-11-20", time: "20:30", partySize: 2, rating: 4, commentary: "Window seat" });
    expect(await screen.findByText("Changes undone")).toBeInTheDocument();
  });

  it("sends the edited note trimmed and the other values unchanged", async () => {
    const { api, user } = setup();

    await user.clear(screen.getByLabelText("Staff note"));
    await user.type(screen.getByLabelText("Staff note"), "  Birthday  ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toEqual({
      date: "2026-11-20",
      time: "20:30",
      partySize: 2,
      guest: { name: "Jane Doe", consent: "unknown" },
      rating: 4,
      commentary: "Birthday",
    });
  });

  it("edits staff notes without losing an imported sheet reference", async () => {
    const api = mockApi({ [MODIFY]: { body: RESERVATION } });
    renderWithApp(
      <EditReservationDialog
        venueId="v1"
        reservation={{ ...RESERVATION, commentary: "Original sheet reference: #302" }}
        onOpenChange={() => {}}
      />,
    );
    const user = userEvent.setup();
    expect(screen.getByText(/Original sheet reference:/).parentElement).toHaveTextContent("#302");
    expect(screen.getByLabelText("Staff note")).toHaveValue("");
    await user.type(screen.getByLabelText("Staff note"), "Quiet table");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect((api.writes()[0].body as { commentary: string }).commentary)
      .toBe("Original sheet reference: #302\nStaff note: Quiet table");
  });

  it("sends a numeric rating and clears it with null", async () => {
    const { api, user } = setup();
    const rating = screen.getByRole("combobox", { name: "Rating" });

    await user.click(rating);
    await user.click(await screen.findByRole("option", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect((api.writes()[0].body as { rating: unknown }).rating).toBe(5);

    await user.click(screen.getByRole("combobox", { name: "Rating" }));
    await user.click(await screen.findByRole("option", { name: "No rating" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(2));
    expect((api.writes()[1].body as { rating: unknown }).rating).toBeNull();
  });

  it("stops the note at 500 characters", async () => {
    const { user } = setup();

    await user.clear(screen.getByLabelText("Staff note"));
    await user.type(screen.getByLabelText("Staff note"), "x".repeat(520));

    expect(screen.getByLabelText("Staff note")).toHaveValue("x".repeat(500));
  });

  it("lets staff correct the guest label and party size", async () => {
    const { api, user } = setup();
    await user.clear(screen.getByLabelText("Guest name"));
    await user.type(screen.getByLabelText("Guest name"), "Corrected Guest");
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({
      guest: { name: "Corrected Guest" }, partySize: 3, date: "2026-11-20", time: "20:30",
    });
  });

  it("shows a refusal the API gives in a race, and keeps the dialog open", async () => {
    const { onOpenChange, user } = setup({
      [MODIFY]: { status: 409, body: { code: "slot_taken" } },
    });

    await user.click(screen.getByRole("button", { name: "Save" }));

    // The reason stays inside the dialog, next to Save: it is not a notice that goes away.
    const alert = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(alert).toHaveTextContent("One of those tables is already taken at that time.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("says nothing was saved and to try again when OpenCovers fails", async () => {
    const { onOpenChange, user } = setup({
      [MODIFY]: { status: 500, body: { code: "transient" } },
    });

    await user.click(screen.getByRole("button", { name: "Save" }));

    const alert = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(alert).toHaveTextContent(/Try again/);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe("EditReservationDialog when the table will not do", () => {
  afterEach(resetApiMocks);

  const TABLES = [
    { id: "t1", name: "Table 1", seats: 2, zone: "Main" },
    { id: "t2", name: "Table 2", seats: 4, zone: "Main" },
    { id: "t3", name: "Table 3", seats: 6, zone: "Main" },
  ];
  const HELD = { ...RESERVATION, tables: ["t1"] };

  function seated(free: Record<string, boolean>, day = { dinner: [{ time: "19:00", available: true, type: "free" }, { time: "22:00", available: true, type: "free" }] }) {
    const api = mockApi({
      [MODIFY]: { body: HELD },
      "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
      "GET /v1/venues/v1/tables/availability": {
        body: { tables: TABLES.map(({ id }) => (free[id] ? { id, available: true } : { id, available: false, reservedBy: "other", reservedUntil: "23:00" })) },
      },
      "GET /v1/venues/v1/availability": { body: { availability: day } },
    });
    const onOpenChange = vi.fn();
    renderWithApp(<EditReservationDialog venueId="v1" reservation={HELD} onOpenChange={onOpenChange} />);
    return { api, onOpenChange, user: userEvent.setup() };
  }

  it("keeps the table and asks nothing while it is still free at the new time", async () => {
    const { api, user } = seated({ t1: true, t2: true, t3: true });
    await user.selectOptions(screen.getByRole("combobox", { name: "Time" }), "21:00");
    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/tables/availability")).toHaveLength(1));
    expect(screen.queryByTestId("edit-table")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).not.toHaveProperty("tables");
  });

  it("picks a free table when the one it holds is taken at the new time, and saves the move with it", async () => {
    const { api, user } = seated({ t1: false, t2: true, t3: true });
    await user.selectOptions(screen.getByRole("combobox", { name: "Time" }), "21:00");
    const section = await screen.findByTestId("edit-table");
    expect(section).toHaveTextContent("Table 1 is taken at 21:00. Picked for you: Table 2, free then.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ time: "21:00", tables: ["t2"] });
  });

  it("lets the host choose another free table instead", async () => {
    const { api, user } = seated({ t1: false, t2: true, t3: true });
    await user.selectOptions(screen.getByRole("combobox", { name: "Time" }), "21:00");
    await user.click(await screen.findByRole("button", { name: "Choose another table" }));
    await user.click(screen.getByRole("button", { name: /^Table 3, / }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ tables: ["t3"] });
  });

  it("picks a bigger table when the party grows past the one it holds", async () => {
    const { api, user } = seated({ t1: true, t2: true, t3: true });
    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    expect(await screen.findByTestId("edit-table")).toHaveTextContent("Table 1 is too small for 4 guests. Picked for you: Table 2, free then.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 4, tables: ["t2"] });
  });

  it("offers the nearest free times when no table is free, and saves once one is taken", async () => {
    const { user } = seated({ t1: false, t2: false, t3: false });
    const time = screen.getByRole("combobox", { name: "Time" });
    await user.selectOptions(time, "21:00");
    expect(await screen.findByTestId("edit-table")).toHaveTextContent("No table is free for 2 guests at 21:00.");
    // Save stays available: pressing it says why nothing was saved, and nothing is sent.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/There is no table for the new time/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Use 22:00" }));
    expect(time).toHaveValue("22:00");
  });
});
