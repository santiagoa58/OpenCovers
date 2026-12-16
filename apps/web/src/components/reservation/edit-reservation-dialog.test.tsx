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

    expect(screen.getByText("Update the details recorded for Jane Doe.")).toBeInTheDocument();
    expect(screen.getByLabelText("Staff note")).toHaveValue("Window seat");
    expect(screen.getByLabelText("Staff note")).toHaveAttribute("maxlength", "500");
    expect(
      screen.getByText("Optional instructions for staff, up to 500 characters. Do not include sensitive personal or health information."),
    ).toBeInTheDocument();
  });

  it("names the consent select by its label", () => {
    setup();
    expect(screen.getByRole("combobox", { name: "Contact consent" })).toBeInTheDocument();
  });

  it("sends the new consent and keeps the rating and note as they were", async () => {
    const { api, onOpenChange, user } = setup();

    await user.click(screen.getByRole("combobox", { name: "Contact consent" }));
    await user.click(await screen.findByRole("option", { name: "Granted" }));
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

  it("shows the API error and keeps the dialog open", async () => {
    const { onOpenChange, user } = setup({
      [MODIFY]: { status: 409, body: { code: "version_conflict" } },
    });

    await user.click(screen.getByRole("button", { name: "Save" }));

    // The reason stays inside the dialog, next to Save, and says what to try: it is not a notice that goes away.
    const alert = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(alert).toHaveTextContent("Could not update the reservation. Try again in a moment.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
