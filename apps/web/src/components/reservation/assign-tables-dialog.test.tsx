import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reservation } from "@/lib/api";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AssignTablesDialog } from "./assign-tables-dialog";

const MODIFY = "POST /v1/venues/v1/reservations/r1/modify";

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
  guest: { name: "Jane Doe", consent: "unknown" },
};

function setup(modify: Parameters<typeof mockApi>[0][string]) {
  const api = mockApi({
    "GET /v1/venues/v1/tables": { body: { tables: [{ id: "t1", name: "Table 1", seats: 4, zone: "Main" }] } },
    "GET /v1/venues/v1/tables/availability": { body: { tables: [{ id: "t1", available: true }] } },
    [MODIFY]: modify,
  });
  const onOpenChange = vi.fn();
  renderWithApp(<AssignTablesDialog venueId="v1" reservation={RESERVATION} onOpenChange={onOpenChange} />);
  return { api, onOpenChange, user: userEvent.setup() };
}

describe("AssignTablesDialog", () => {
  afterEach(resetApiMocks);

  it("keeps a refused table inside the dialog, next to Save, until another one is picked", async () => {
    const { onOpenChange, user } = setup({ status: 409, body: { code: "slot_taken" } });
    const dialog = screen.getByRole("dialog");

    await user.click(await within(dialog).findByRole("button", { name: /^Table 1/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save tables" }));

    // The dialog is still open, so the reason belongs in it: a notice above would be gone before the table is changed.
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("One of those tables is already taken at that time. Pick another table.");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getAllByText(/already taken at that time/)).toHaveLength(1);

    await user.click(within(dialog).getByRole("button", { name: /^Table 1/ }));
    await waitFor(() => expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument());
  });

  it("says which table is closed when the layout changed in the meantime, never a code", async () => {
    const tables = [{ id: "t1", name: "Table 1", reason: "joined", with: ["Table 2"], until: null }];
    const { user } = setup({ status: 409, body: { code: "table_unavailable", details: { tables } } });
    const dialog = screen.getByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: /^Table 1/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save tables" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Table 1 is joined with Table 2 at that time. Pick another table or time.");
  });
});
