import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { NavigationProvider } from "@/components/layout/navigation";
import { WalkInDialog } from "./walk-in-dialog";

const WALK_IN = "POST /v1/venues/v1/reservations/walk-in";

function setup(
  props: Partial<Parameters<typeof WalkInDialog>[0]> = {},
  extra: Parameters<typeof mockApi>[0] = {},
) {
  const api = mockApi({ [WALK_IN]: { body: { id: "r1" } }, ...extra });
  const onOpenChange = vi.fn();
  renderWithApp(<WalkInDialog venueId="v1" open onOpenChange={onOpenChange} {...props} />);
  return { api, onOpenChange, user: userEvent.setup() };
}

/** The alert about the whole form, above its buttons. */
const formAlert = () => document.querySelector<HTMLElement>("[data-slot=inline-alert]");
async function refused() {
  await waitFor(() => expect(formAlert()).not.toBeNull());
  return formAlert() as HTMLElement;
}

describe("WalkInDialog", () => {
  afterEach(resetApiMocks);

  it("seats the default party of two as a number and leaves table choice to the engine", async () => {
    const { api, onOpenChange, user } = setup();

    await user.click(screen.getByRole("button", { name: "Seat party" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [req] = api.calls("POST", "/v1/venues/v1/reservations/walk-in");
    expect(req.body).toEqual({ partySize: 2, guest: { consent: "unknown" } });
    expect(req.headers["Idempotency-Key"]).toBeTruthy();
    expect(await screen.findByText("Party seated")).toBeInTheDocument();
  });

  it("offers Undo after seating: the walk-in is cancelled", async () => {
    const { api, user } = setup({}, { "POST /v1/venues/v1/reservations/r1/cancel": { body: { id: "r1", status: "cancelled" } } });

    await user.click(screen.getByRole("button", { name: "Seat party" }));
    // The test keeps the dialog mounted, which blocks pointer events outside it; the app closes it first.
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

    await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/reservations/r1/cancel")).toHaveLength(1));
    expect(await screen.findByText("Reservation cancelled")).toBeInTheDocument();
  });

  it("asks for consent only once there is a contact, and names the select by its label", async () => {
    const { user } = setup();
    expect(screen.queryByRole("combobox", { name: "Contact consent" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Email or phone"), "jane@example.com");
    expect(screen.getByRole("combobox", { name: "Contact consent" })).toBeInTheDocument();
  });

  it("sends the party size, guest details and consent the host entered", async () => {
    const { api, user } = setup();

    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    await user.type(screen.getByLabelText("Guest name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email or phone"), "jane@example.com");
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "Agreed" }));
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toEqual({
      partySize: 4,
      guest: { name: "Jane Doe", contact: "jane@example.com", consent: "granted" },
    });
  });

  it("seats the guest at the chosen table", async () => {
    const { api, user } = setup({ tableId: "t7", tableName: "Table 7" });

    expect(screen.getByText("Seat at Table 7")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 2, tables: ["t7"] });
  });

  it("rejects an empty party size before calling the server", async () => {
    const { api, user } = setup();

    await user.click(screen.getByRole("radio", { name: "9 guests or more" }));
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    const alert = await refused();
    expect(alert).toHaveTextContent("How many guests?");
    expect(alert).toHaveTextContent("Enter the party size.");
    expect(api.writes()).toHaveLength(0);

    // The way out puts the number field in hand; the reason stays until a number is there.
    await user.click(within(alert).getByRole("button", { name: "Change party size" }));
    expect(field).toHaveFocus();
    expect(formAlert()).not.toBeNull();
    await user.type(field, "9");
    expect(formAlert()).toBeNull();
  });

  it("says inside the form that the tapped table is taken, and seats the party at any free one instead", async () => {
    let taken = true;
    const { api, onOpenChange, user } = setup(
      { tableId: "t7", tableName: "Table 7" },
      { [WALK_IN]: () => (taken ? { status: 409, body: { code: "slot_taken" } } : { body: { id: "r1" } }) },
    );

    await user.click(screen.getByRole("button", { name: "Seat party" }));

    const alert = await refused();
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveTextContent("Table 7 is taken");
    expect(alert).toHaveTextContent("This party can sit at another free table that fits.");
    // Above the buttons of the form, and not as a passing message.
    const footer = document.querySelector("[data-slot=sticky-footer]") as HTMLElement;
    expect(alert.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector("[data-sonner-toast]")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    taken = false;
    await user.click(within(alert).getByRole("button", { name: "Seat at any free table" }));
    expect(formAlert()).toBeNull();
    expect(screen.queryByText("Seat at Table 7")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const sent = api.calls("POST", "/v1/venues/v1/reservations/walk-in");
    expect(sent[0].body).toMatchObject({ tables: ["t7"] });
    expect(sent[1].body).not.toHaveProperty("tables");
  });

  it("offers the waitlist when no table is free for the party", async () => {
    mockApi({ [WALK_IN]: { status: 409, body: { code: "no_suitable_table" } } });
    const goTo = vi.fn();
    const onOpenChange = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "write" }}>
        <WalkInDialog venueId="v1" open onOpenChange={onOpenChange} />
      </NavigationProvider>,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Seat party" }));

    const alert = await refused();
    expect(alert).toHaveTextContent("No free table right now");
    expect(alert).toHaveTextContent("No free table seats 2 guests right now.");
    await user.click(within(alert).getByRole("button", { name: "Go to the waitlist" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(goTo).toHaveBeenCalledExactlyOnceWith("waitlist");
  });

  it("says the venue is closed when a walk-in comes outside opening hours", async () => {
    const { user } = setup({}, { [WALK_IN]: { status: 422, body: { code: "outside_hours" } } });
    await user.click(screen.getByRole("button", { name: "Seat party" }));

    const alert = await refused();
    expect(alert).toHaveTextContent("The restaurant is closed right now");
    expect(alert).toHaveTextContent("A walk-in can only be seated during opening hours.");
  });

  it("says nothing was saved when the server gives no reason it knows, and keeps the dialog open", async () => {
    const { onOpenChange, user } = setup(
      {},
      { [WALK_IN]: { status: 409, body: { code: "no_table_available" } } },
    );

    await user.click(screen.getByRole("button", { name: "Seat party" }));

    const alert = await refused();
    expect(alert).toHaveTextContent("Couldn't seat the party");
    expect(alert).toHaveTextContent("Nothing was saved. Try again in a moment.");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    // Changing the party is changing something: the old reason goes.
    await user.click(screen.getByRole("radio", { name: "4 guests" }));
    expect(formAlert()).toBeNull();
  });

  it("holds the seating back in a venue without opening hours, and says who can add them", async () => {
    mockApi({ "GET /v1/venues/v1/services": { body: { services: [] } } });
    renderWithApp(
      <NavigationProvider value={{ goTo: vi.fn(), role: "admin" }}>
        <WalkInDialog venueId="v1" open onOpenChange={vi.fn()} />
      </NavigationProvider>,
    );

    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add opening hours" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Seat party" })).toBeDisabled();
  });

  it("takes every table of a join and counts the seats they have together", async () => {
    const tables = [{ id: "t1", name: "T1", seats: 2, zone: "" }, { id: "t2", name: "T2", seats: 2, zone: "" }];
    const { api, user } = setup(
      { tableId: "t1", tableName: "T1", joined: { tables: ["t1", "t2"], seats: 6 } },
      { "GET /v1/venues/v1/tables": { body: { tables } } },
    );
    expect(await screen.findByText("Seat at T1 + T2")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "5 guests" }));
    expect(screen.queryByText(/has 2 seats/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Seat party" }));
    await waitFor(() => expect(api.writes()).toHaveLength(1));
    expect(api.writes()[0].body).toMatchObject({ partySize: 5, tables: ["t1", "t2"] });
  });

  it("says why a closed table was refused and offers any other one", async () => {
    const details = { tables: [{ id: "t7", name: "Table 7", reason: "closed", until: null }] };
    const { user } = setup({ tableId: "t7", tableName: "Table 7" }, { [WALK_IN]: { status: 409, body: { code: "table_unavailable", details } } });
    await user.click(screen.getByRole("button", { name: "Seat party" }));
    const alert = await refused();
    expect(alert).toHaveTextContent("Table 7 is closed at that time.");
    expect(within(alert).getAllByRole("button")).toHaveLength(1);
  });
});
