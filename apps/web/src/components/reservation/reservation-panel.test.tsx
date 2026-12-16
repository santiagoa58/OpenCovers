import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reservation } from "@/lib/api";
import { shiftIso, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { ReservationPanel } from "./reservation-panel";

const BASE = "/v1/venues/v1/reservations/r1";
const TABLES = [
  { id: "t1", name: "Table 1", seats: 2, zone: "Main" },
  { id: "t2", name: "Table 2", seats: 4, zone: "Main" },
  { id: "t3", name: "Table 3", seats: 4, zone: "Patio" },
];

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: "r1",
    venueId: "v1",
    date: "2026-11-21",
    time: "20:00",
    service: "dinner",
    partySize: 2,
    status: "booked",
    version: 1,
    bookedVia: "phone",
    guest: { name: "Ana Pérez", contact: "ana@example.test", consent: "granted" },
    tables: ["t1"],
    ...overrides,
  } as Reservation;
}

function setup(
  current: Reservation,
  props: { readOnly?: boolean; onMoveOnFloor?: (r: Reservation) => void; routes?: Parameters<typeof mockApi>[0] } = {},
) {
  const onClose = vi.fn();
  const api = mockApi({
    [`GET ${BASE}`]: { body: current },
    "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
    "GET /v1/venues/v1/tables/availability": {
      body: { tables: [{ id: "t1", available: true }, { id: "t2", available: true }, { id: "t3", available: false, reservedUntil: "21:30" }] },
    },
    [`POST ${BASE}/status`]: (req) => ({ body: { ...current, status: (req.body as { status: string }).status } }),
    [`POST ${BASE}/modify`]: (req) => ({ body: { ...current, tables: (req.body as { tables: string[] }).tables } }),
    [`POST ${BASE}/cancel`]: { body: { ...current, status: "cancelled" } },
    ...props.routes,
  });
  renderWithApp(<ReservationPanel venueId="v1" reservationId="r1" onClose={onClose} readOnly={props.readOnly ?? false} onMoveOnFloor={props.onMoveOnFloor} />);
  // The panel stays open here (onClose is a spy), and the bare test toaster is not clickable over a modal.
  return { api, onClose, user: userEvent.setup({ pointerEventsCheck: 0 }) };
}

describe("ReservationPanel", () => {
  afterEach(resetApiMocks);

  it("offers no Seat or No-show for a later day, and says when the party can be seated", async () => {
    setup(reservation({ date: shiftIso(todayIso(), 1) }));
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    expect(await within(panel).findByText("You can seat this party on the day of the reservation.")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Seat" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "No-show" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Cancel reservation" })).toBeInTheDocument();
  });

  it("seats an early arrival on the day, but offers No-show only once the time has come", async () => {
    setup(reservation({ date: todayIso(), time: "23:59" }));
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    expect(await within(panel).findByRole("button", { name: "Seat" })).toBeEnabled();
    expect(within(panel).queryByRole("button", { name: "No-show" })).not.toBeInTheDocument();
  });

  it("seats a booked party in one tap, closes and offers to undo", async () => {
    const { api, onClose, user } = setup(reservation());
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: "Seat" }));
    // The header names the table once; a table that fits adds no line above the grid.
    expect(within(panel).getByTestId("panel-tables")).toHaveTextContent(/^Table/);
    expect(within(panel).queryByTestId("table-picker-summary")).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls("POST", `${BASE}/status`)).toHaveLength(1));
    expect(api.calls("POST", `${BASE}/status`)[0].body).toEqual({ status: "seated" });
    expect(api.calls("POST", `${BASE}/status`)[0].headers["Idempotency-Key"]).toBeTruthy();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await screen.findByText("Ana Pérez seated")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/status`)).toHaveLength(2));
    expect(api.calls("POST", `${BASE}/status`)[1].body).toEqual({ status: "booked" });
  });

  it("asks for a table before seating a party without one, then assigns and seats together", async () => {
    const { api, user } = setup(reservation({ tables: [] }));
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    const seat = await within(panel).findByRole("button", { name: "Seat" });
    expect(seat).toBeDisabled();
    expect(within(panel).getByText("Pick a table below to seat this party.")).toBeInTheDocument();
    await user.click(await within(panel).findByRole("button", { name: /^Table 2/ }));
    await user.click(within(panel).getByRole("button", { name: "Seat at Table 2" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/status`)).toHaveLength(1));
    expect(api.calls("POST", `${BASE}/modify`)[0].body).toEqual({ tables: ["t2"] });
    const order = api.writes().map((r) => r.path.split("/").pop());
    expect(order).toEqual(["modify", "status"]);
  });

  it("shows which tables another party holds, and until when", async () => {
    setup(reservation());
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    const taken = await within(panel).findByRole("button", { name: /^Table 3/ });
    await waitFor(() => expect(taken).toHaveTextContent("until 21:30"));
  });

  it("changes the table without seating, and can put it back", async () => {
    const { api, user } = setup(reservation());
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: /^Table 1/ }));
    await user.click(within(panel).getByRole("button", { name: /^Table 2/ }));
    await user.click(within(panel).getByRole("button", { name: "Reset" }));
    expect(within(panel).queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /^Table 1/ }));
    await user.click(within(panel).getByRole("button", { name: /^Table 2/ }));
    await user.click(within(panel).getByRole("button", { name: "Save tables" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/modify`)).toHaveLength(1));
    expect(api.calls("POST", `${BASE}/modify`)[0].body).toEqual({ tables: ["t2"] });
    expect(api.calls("POST", `${BASE}/status`)).toHaveLength(0);
  });

  it("says inside the panel why a table change was refused, and keeps the choice", async () => {
    const { onClose, user } = setup(reservation(), { routes: { [`POST ${BASE}/modify`]: { status: 409, body: { code: "slot_taken" } } } });
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: /^Table 1/ }));
    await user.click(within(panel).getByRole("button", { name: /^Table 2/ }));
    await user.click(within(panel).getByRole("button", { name: "Save tables" }));
    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("One of those tables is already taken at that time. Pick another table.");
    // Said once, where the host is looking: no passing notice repeats it outside the panel.
    expect(screen.getAllByText("One of those tables is already taken at that time. Pick another table.")).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(within(panel).getByRole("button", { name: "Save tables" })).toBeEnabled();
    // Choosing again takes the old answer away.
    await user.click(within(panel).getByRole("button", { name: "Reset" }));
    expect(within(panel).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says inside the panel why a party could not be seated, and stays open", async () => {
    const { onClose, user } = setup(reservation(), { routes: { [`POST ${BASE}/status`]: { status: 409, body: { code: "slot_taken" } } } });
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: "Seat" }));
    const alert = await within(panel).findByRole("alert");
    expect(alert).toHaveTextContent("One of those tables is already taken at that time. Pick another table.");
    expect(within(within(panel).getByRole("region", { name: /actions/i })).getByRole("alert")).toBe(alert);
    expect(screen.getAllByText("One of those tables is already taken at that time. Pick another table.")).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ends the visit of a seated party, which frees the table", async () => {
    const { api, onClose, user } = setup(reservation({ status: "seated" }));
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    expect(await within(panel).findByText("Frees the table for the next party.")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "End visit" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/status`)).toHaveLength(1));
    expect(api.calls("POST", `${BASE}/status`)[0].body).toEqual({ status: "attended" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await screen.findByText("Visit ended for Ana Pérez")).toBeInTheDocument();
  });

  it("asks before cancelling, because a cancellation is final once it is sent", async () => {
    const { api, user } = setup(reservation());
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: "Cancel reservation" }));
    const confirm = await screen.findByRole("dialog", { name: "Cancel this reservation?" });
    expect(api.calls("POST", `${BASE}/cancel`)).toHaveLength(0);
    await user.click(within(confirm).getByRole("button", { name: "Cancel reservation" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/cancel`)).toHaveLength(1));
  });

  it("can reopen a visit that was ended by mistake", async () => {
    const { api, user } = setup(reservation({ status: "attended" }));
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: "Reopen visit" }));
    await waitFor(() => expect(api.calls("POST", `${BASE}/status`)).toHaveLength(1));
    expect(api.calls("POST", `${BASE}/status`)[0].body).toEqual({ status: "seated" });
  });

  it("hands the party to the floor plan to be moved by a tap", async () => {
    const onMoveOnFloor = vi.fn();
    const { user } = setup(reservation(), { onMoveOnFloor });
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    await user.click(await within(panel).findByRole("button", { name: "Pick on floor plan" }));
    expect(onMoveOnFloor).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
  });

  it("shows the reservation without any action to someone who can only read", async () => {
    const { api } = setup(reservation(), { readOnly: true });
    const panel = await screen.findByRole("dialog", { name: "Ana Pérez" });
    expect(await within(panel).findByText("ana@example.test")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Seat" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Cancel reservation" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /^Table 2/ })).not.toBeInTheDocument();
    expect(api.calls("GET", "/v1/venues/v1/tables/availability")).toHaveLength(0);
  });
});
