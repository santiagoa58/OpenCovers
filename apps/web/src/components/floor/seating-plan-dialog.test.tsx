import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { SeatingPlanDialog } from "./seating-plan-dialog";

const tables = [
  { id: "14", name: "14", seats: 2 },
  { id: "50.1", name: "50.1", seats: 4 },
  { id: "30", name: "30", seats: 6 },
];
const reservation = (id: string, name: string, table: string) => ({
  id, venueId: "v1", date: "2026-11-21", time: "17:00", service: "dinner", partySize: 2, status: "booked",
  durationMinutes: 90, version: 1, guest: { name }, tables: [table],
});
function setup(status = 200) {
  const api = mockApi({
    "GET /v1/venues/v1/reservations/search": { body: { reservations: [reservation("a", "Alice", "14"), reservation("b", "Bob", "50.1")] } },
    "GET /v1/venues/v1/tables": { body: { tables } },
    "POST /v1/venues/v1/seating-plan": { status, body: status === 200 ? { applied: true } : { code: "slot_taken" } },
  });
  const close = vi.fn();
  renderWithApp(<SeatingPlanDialog venueId="v1" date="2026-11-21" onClose={close} />);
  return { user: userEvent.setup(), api, close };
}
describe("SeatingPlanDialog", () => {
  afterEach(() => { resetApiMocks(); vi.restoreAllMocks(); });
  it("edits an occupied table, resolves the swap and sends only one final write", async () => {
    const { user, api, close } = setup();
    const guests = await screen.findByRole("spinbutton", { name: "Guests for Alice" });
    await user.clear(guests);
    await user.type(guests, "3");
    expect(screen.getByText("Alice: 3 guests, room for 2.")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Move Alice to a table" }), "50.1");
    expect(screen.getByText("50.1: Alice and Bob are there at the same time. Move one.")).toBeInTheDocument();
    const apply = screen.getByRole("button", { name: "Save changes" });
    expect(apply).toBeDisabled();
    expect(api.writes()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Select Bob to move" }));
    await user.click(within(screen.getByRole("region", { name: "Tables" })).getByRole("button", { name: /14 · seats 2/ }));
    expect(apply).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(apply).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Move Bob to a table" }), "14");
    await user.click(apply);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(api.writes()).toHaveLength(1);
    expect(api.writes()[0].body).toEqual({ changes: [
      { id: "a", expectedVersion: 1, partySize: 3, tables: ["50.1"] },
      { id: "b", expectedVersion: 1, partySize: 2, tables: ["14"] },
    ] });
  });
  it("offers Undo after the plan is saved: every party goes back to its old table and size", async () => {
    const { user, api, close } = setup();
    const guests = await screen.findByRole("spinbutton", { name: "Guests for Alice" });
    await user.clear(guests);
    await user.type(guests, "4");
    await user.selectOptions(screen.getByRole("combobox", { name: "Move Alice to a table" }), "30");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const toast = await screen.findByText("Seating plan saved");
    // The test's `onClose` does not unmount the dialog, which keeps the page inert: click without the pointer check.
    fireEvent.click(within(toast.closest("li") as HTMLElement).getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Seating plan undone")).toBeInTheDocument();
    const writes = api.calls("POST", "/v1/venues/v1/seating-plan");
    expect(writes).toHaveLength(2);
    expect(writes[0].body).toEqual({ changes: [{ id: "a", expectedVersion: 1, partySize: 4, tables: ["30"] }] });
    // The way back: the old table and size, at the version the save gave the booking, under a new key.
    expect(writes[1].body).toEqual({ changes: [{ id: "a", expectedVersion: 2, partySize: 2, tables: ["14"] }] });
    expect(writes[1].headers["Idempotency-Key"]).not.toBe(writes[0].headers["Idempotency-Key"]);
  });
  it("retains the draft when the server rejects the final arrangement", async () => {
    const { user, api, close } = setup(409);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Move Alice to a table" }), "30");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByRole("button", { name: "Reload plan" });
    expect(screen.getByRole("button", { name: "Remove 30 from Alice" })).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(api.writes()).toHaveLength(1);
  });
  it("discards a draft without saving", async () => {
    const { user, api, close } = setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.selectOptions(await screen.findByRole("combobox", { name: "Move Alice to a table" }), "30");
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(close).toHaveBeenCalledOnce();
    expect(api.writes()).toHaveLength(0);
  });
});
