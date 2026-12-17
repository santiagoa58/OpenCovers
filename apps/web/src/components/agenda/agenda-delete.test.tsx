import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Reservation, Role } from "@/lib/api";
import { NavigationProvider } from "@/components/layout/navigation";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AgendaView } from "./agenda-view";

// ADR-0037: an admin deletes cancelled and no-show reservations from the folded group of the Agenda.
function reservation(overrides: Partial<Reservation>): Reservation {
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
    guest: { name: "Party", consent: "unknown" },
    ...overrides,
  };
}

const DAY = [
  reservation({ id: "kept", time: "13:00", guest: { name: "Lunch party", consent: "unknown" } }),
  reservation({ id: "c1", time: "20:00", status: "cancelled", guest: { name: "Mistake one", consent: "unknown" } }),
  reservation({ id: "c2", time: "20:30", status: "cancelled", guest: { name: "Mistake two", consent: "unknown" } }),
  reservation({ id: "n1", time: "21:00", status: "no_show", guest: { name: "Did not come", consent: "unknown" } }),
];

function setup(role: Role | undefined, refuse: string[] = []) {
  const state = { day: DAY };
  const remove = (id: string) => () => {
    if (refuse.includes(id)) return { status: 409, body: { code: "invalid_transition" } };
    state.day = state.day.filter((row) => row.id !== id);
    return { body: { id, version: 3 } };
  };
  const api = mockApi({
    "GET /v1/venues/v1/agenda": () => ({ body: { reservations: state.day } }),
    "DELETE /v1/venues/v1/reservations/c1": remove("c1"),
    "DELETE /v1/venues/v1/reservations/c2": remove("c2"),
    "DELETE /v1/venues/v1/reservations/n1": remove("n1"),
  });
  renderWithApp(
    <NavigationProvider value={{ role, goTo: () => {} }}>
      <AgendaView venueId="v1" />
    </NavigationProvider>,
  );
  return { api, user: userEvent.setup() };
}

const deletes = (api: ReturnType<typeof mockApi>) => api.writes().filter((write) => write.method === "DELETE");

async function openGone(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "3 cancelled or no-shows" }));
}

async function openRowMenu(user: ReturnType<typeof userEvent.setup>, guest: string) {
  const row = screen.getByText(guest).closest("[data-slot=reservation-row]") as HTMLElement;
  await user.click(within(row).getByRole("button", { name: /^More actions for/ }));
}

describe("deleting cancelled and no-show reservations", () => {
  afterEach(resetApiMocks);

  it("offers Delete in the menu of a cancelled row, asks first, and deletes that one only", async () => {
    const { api, user } = setup("admin");
    await openGone(user);
    await openRowMenu(user, "Mistake one");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete 1 reservation?" });
    expect(dialog).toHaveTextContent("This can't be undone.");
    expect(deletes(api)).toHaveLength(0);
    const confirm = within(dialog).getByRole("button", { name: "Delete 1 reservation" });
    // Only the button that deletes is red.
    expect(confirm).toHaveAttribute("data-variant", "destructive");
    expect(within(dialog).getByRole("button", { name: "Keep it" })).not.toHaveAttribute("data-variant", "destructive");
    await user.click(confirm);

    await waitFor(() => expect(deletes(api).map((write) => write.path)).toEqual(["/v1/venues/v1/reservations/c1"]));
    expect(deletes(api)[0]?.headers["Idempotency-Key"]).toBeTruthy();
    expect(await screen.findByText("1 reservation deleted")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Mistake one")).not.toBeInTheDocument());
    expect(screen.getByText("Mistake two")).toBeInTheDocument();
  });

  it("writes nothing when the person keeps them", async () => {
    const { api, user } = setup("admin");
    await openGone(user);
    await openRowMenu(user, "Did not come");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(deletes(api)).toHaveLength(0);
    expect(screen.getByText("Did not come")).toBeInTheDocument();
  });

  it("deletes the whole group from its header, saying how many, in one request each", async () => {
    const { api, user } = setup("admin");
    await screen.findByText("Lunch party");
    await user.click(screen.getByRole("button", { name: "Delete all 3 cancelled and no-show reservations" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete 3 reservations?" });
    expect(dialog).toHaveTextContent("They're deleted for good. This can't be undone.");
    await user.click(within(dialog).getByRole("button", { name: "Delete 3 reservations" }));

    await waitFor(() => expect(deletes(api).map((write) => write.path).sort()).toEqual([
      "/v1/venues/v1/reservations/c1",
      "/v1/venues/v1/reservations/c2",
      "/v1/venues/v1/reservations/n1",
    ]));
    expect(await screen.findByText("3 reservations deleted")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("agenda-gone")).not.toBeInTheDocument());
    expect(screen.getByText("Lunch party")).toBeInTheDocument();
  });

  it("says how many could not be deleted", async () => {
    const { user } = setup("admin", ["c2"]);
    await screen.findByText("Lunch party");
    await user.click(screen.getByRole("button", { name: "Delete all 3 cancelled and no-show reservations" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete 3 reservations" }));
    expect(await screen.findByText("2 reservations deleted")).toBeInTheDocument();
    expect(await screen.findByText("Couldn't delete 1 reservation. Try again in a moment.")).toBeInTheDocument();
  });

  it("offers neither the row's Delete nor the group's to someone who is not an admin", async () => {
    const { user } = setup("write");
    await openGone(user);
    expect(screen.queryByRole("button", { name: /^Delete all/ })).not.toBeInTheDocument();
    await openRowMenu(user, "Mistake one");
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("does not offer Delete on a booking that is still coming", async () => {
    const { user } = setup("admin");
    await screen.findByText("Lunch party");
    await openRowMenu(user, "Lunch party");
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
  });
});
