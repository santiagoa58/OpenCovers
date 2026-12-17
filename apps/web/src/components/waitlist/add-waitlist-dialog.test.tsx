import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WaitlistEntry } from "@/lib/api";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AddWaitlistHost } from "@/test/add-waitlist-host";

const entry = (id: string, name: string, minutesAgo: number): WaitlistEntry => ({
  id,
  venueId: "v1",
  partySize: 2,
  zone: "",
  guestName: name,
  guestContact: "",
  status: "waiting",
  reservationId: null,
  createdAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
});

const TABLES = {
  tables: [
    { id: "t1", name: "T1", seats: 2, zone: "Room" },
    { id: "t2", name: "T2", seats: 2, zone: "Terrace" },
  ],
};
const ADD = "/v1/venues/v1/waitlist";

function setup(tables = TABLES) {
  const api = mockApi({
    "GET /v1/venues/v1/tables": { body: tables },
    [`POST ${ADD}`]: { body: { entries: [entry("w1", "Older", 12), entry("w2", "Lee", 0)] } },
    "POST /v1/venues/v1/waitlist/w2/cancel": { body: { entries: [entry("w1", "Older", 12)] } },
  });
  const close = vi.fn();
  renderWithApp(<AddWaitlistHost venueId="v1" onClose={close} />);
  return { api, close, user: userEvent.setup() };
}

describe("AddWaitlistDialog", () => {
  afterEach(resetApiMocks);

  it("adds a party with one tap for the size and one for the area", async () => {
    const { api, close, user } = setup();
    expect(screen.getByRole("radio", { name: "2 guests" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "5 guests" }));
    await user.click(await screen.findByRole("radio", { name: "Terrace" }));
    await user.type(screen.getByLabelText("Guest name"), " Lee ");
    await user.type(screen.getByLabelText("Email or phone"), "lee@example.com");
    await user.click(screen.getByRole("button", { name: "Add 5 guests" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(api.calls("POST", ADD)[0].body).toEqual({ partySize: 5, zone: "Terrace", guest: { name: "Lee", contact: "lee@example.com" } });
    expect(await screen.findByText("Lee added to the waitlist, position 2")).toBeInTheDocument();
  });

  it("takes a large party with the stepper and needs nothing but a size", async () => {
    const { api, user } = setup();
    // One way to give the size: the stepper is not there until the party is larger than the eight buttons.
    expect(screen.queryByRole("button", { name: "One guest more" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "9 guests or more" }));
    await user.click(screen.getByRole("button", { name: "One guest more" }));
    expect(screen.getByRole("button", { name: "Add 10 guests" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "One guest fewer" }));
    await user.click(screen.getByRole("button", { name: "Add 9 guests" }));
    await waitFor(() => expect(api.calls("POST", ADD)).toHaveLength(1));
    expect(api.calls("POST", ADD)[0].body).toEqual({ partySize: 9, guest: {} });
  });

  it("keeps the add button available when the size is wrong, and sends the focus to it instead of adding", async () => {
    const { api, user } = setup();
    await user.click(screen.getByRole("radio", { name: "9 guests or more" }));
    const size = screen.getByRole("spinbutton");
    await user.clear(size);
    const add = screen.getByRole("button", { name: "Add to waitlist" });
    expect(add).toBeEnabled();
    await user.click(add);
    await waitFor(() => expect(size).toHaveFocus());
    expect(size).toHaveAttribute("aria-invalid", "true");
    expect(api.calls("POST", ADD)).toHaveLength(0);
  });

  it("does not ask where to sit when the venue has one area", async () => {
    setup({ tables: [TABLES.tables[0]] });
    await screen.findByRole("radio", { name: "2 guests" });
    await waitFor(() => expect(screen.queryByText("Where would they like to sit?")).not.toBeInTheDocument());
  });

  it("offers Undo after adding: the party is taken off the list again", async () => {
    const { api, user } = setup();
    await user.type(screen.getByLabelText("Guest name"), "Lee");
    await user.click(screen.getByRole("button", { name: "Add 2 guests" }));
    await screen.findByText("Lee added to the waitlist, position 2");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Lee removed from the waitlist")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/waitlist/w2/cancel")).toHaveLength(1);
  });

  it("says inside the dialog why a party could not be added, and lets the person try again", async () => {
    let refuse = true;
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      [`POST ${ADD}`]: () => (refuse ? { status: 409, body: { code: "waitlist_unavailable" } } : { body: { entries: [entry("w2", "Lee", 0)] } }),
    });
    const close = vi.fn();
    renderWithApp(<AddWaitlistHost venueId="v1" onClose={close} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add 2 guests" }));
    const alert = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(alert).toHaveTextContent("The waitlist isn't open for that date.");
    expect(close).not.toHaveBeenCalled();
    // The message leaves with the next try, and the dialog closes once it works.
    refuse = false;
    await user.click(screen.getByRole("button", { name: "Add 2 guests" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(api.calls("POST", ADD)).toHaveLength(2);
  });

  it("does not offer an area that only an extra table of a floor layout has", async () => {
    setup({ tables: [...TABLES.tables, { id: "x1", name: "X1", seats: 2, zone: "Garden", layoutOnly: true }] } as typeof TABLES);
    expect(await screen.findByRole("radio", { name: "Terrace" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Garden" })).not.toBeInTheDocument();
  });
});
