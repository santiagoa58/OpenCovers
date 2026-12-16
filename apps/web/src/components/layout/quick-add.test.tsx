import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme-provider";
import { useUiStore } from "@/stores/ui-store";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useNavigation } from "./navigation";

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { email: "ana@example.com" } } }), signOut: vi.fn() },
}));

// Only the page around the screens is tested here: the + sheet, and where its choices lead.
vi.mock("../agenda/agenda-view", () => ({ AgendaView: () => <p>AgendaView</p> }));
vi.mock("../floor/floor-view", () => ({ FloorView: () => <p>FloorView</p> }));
vi.mock("../waitlist/waitlist-view", () => ({ WaitlistView: () => <p>WaitlistView</p> }));
vi.mock("../setup/setup-view", () => ({ SetupView: () => <p>SetupView</p> }));
vi.mock("../team/team-view", () => ({ TeamView: () => <p>TeamView</p> }));
vi.mock("../availability/availability-view", () => ({
  AvailabilityView: () => {
    const nav = useNavigation();
    return (
      <>
        <p>AvailabilityView</p>
        <button type="button" onClick={() => nav?.openFreeTimes?.({ date: "2026-11-22", partySize: 6 })}>another day</button>
      </>
    );
  },
}));

import { Dashboard } from "../dashboard";

const DINNER = { id: "s1", name: "dinner", startTime: "19:00", endTime: "23:00", daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };

function show({ role = "admin", services = [DINNER], at = "/" }: { role?: string; services?: unknown[]; at?: string } = {}) {
  window.history.replaceState(null, "", at);
  const api = mockApi({
    "GET /v1/venues": { body: { venues: [{ id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role }] } },
    "GET /v1/venues/v1/services": { body: { services } },
    "GET /v1/venues/v1/tables": { body: { tables: [] } },
    "GET /v1/venues/v1/availability": { body: { availability: {} } },
  });
  renderWithApp(
    <ThemeProvider>
      <Dashboard />
    </ThemeProvider>,
  );
  return { api, user: userEvent.setup() };
}

async function openSheet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Add a reservation or a walk-in" }));
  return screen.findByRole("dialog", { name: "Add" });
}

beforeEach(() => useUiStore.setState({ venueId: "v1" }));
afterEach(() => {
  resetApiMocks();
  window.history.replaceState(null, "", "/");
});

describe("the + sheet", () => {
  it("keeps the reservation and the walk-in first, with the quieter choices in a group under them", async () => {
    const { user } = show();
    const sheet = await openSheet(user);

    const names = within(sheet).getAllByRole("button").map((button) => button.textContent);
    expect(names.findIndex((name) => name?.startsWith("New reservation"))).toBeLessThan(names.indexOf("Find a free time"));
    expect(names.findIndex((name) => name?.startsWith("Seat walk-in now"))).toBeLessThan(names.indexOf("Find a free time"));
    const more = within(sheet).getByRole("group", { name: "More" });
    expect(within(more).getByRole("button", { name: "Find a free time" })).toBeInTheDocument();
    expect(within(more).getByRole("button", { name: "Add opening hours" })).toBeInTheDocument();
    // With opening hours in place nothing is wrong, so nothing is said about them.
    expect(within(sheet).queryByText("No opening hours yet")).not.toBeInTheDocument();
  });

  it("opens the free times of the day being looked at and remembers the screen for the way back", async () => {
    const { user } = show({ at: "/?view=agenda&date=2026-11-20" });
    const sheet = await openSheet(user);

    await user.click(within(sheet).getByRole("button", { name: "Find a free time" }));

    expect(await screen.findByText("AvailabilityView")).toBeInTheDocument();
    const address = new URLSearchParams(window.location.search);
    expect(address.get("view")).toBe("availability");
    expect(address.get("date")).toBe("2026-11-20");
    expect(address.get("from")).toBe("agenda");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add" })).not.toBeInTheDocument());

    // Asked again from the free times themselves, the way back still leads to where the person started.
    await user.click(screen.getByRole("button", { name: "another day" }));
    const again = new URLSearchParams(window.location.search);
    expect(again.get("date")).toBe("2026-11-22");
    expect(again.get("party")).toBe("6");
    expect(again.get("from")).toBe("agenda");

    // Leaving for another screen forgets it.
    await user.click(screen.getAllByRole("button", { name: "Waitlist" })[0]);
    expect(await screen.findByText("WaitlistView")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("from")).toBeNull();
  });

  it("opens the form for opening hours right there, for an admin", async () => {
    const { user } = show();
    const sheet = await openSheet(user);

    await user.click(within(sheet).getByRole("button", { name: "Add opening hours" }));

    const form = await screen.findByRole("dialog");
    expect(within(form).getByText("Opens")).toBeInTheDocument();
    expect(within(form).getByText("Closes")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();
  });

  it("does not offer opening hours to someone the engine would refuse", async () => {
    const { user } = show({ role: "write" });
    const sheet = await openSheet(user);

    expect(within(sheet).getByRole("button", { name: "Find a free time" })).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
  });

  it("puts opening hours first, with why, in a venue that has none", async () => {
    const { user } = show({ services: [] });
    const sheet = await openSheet(user);

    expect(await within(sheet).findByText("No opening hours yet")).toBeInTheDocument();
    expect(within(sheet).getByText("Nothing can be booked until you add your hours, such as lunch or dinner.")).toBeInTheDocument();
    // One button for it, above everything else, instead of a second one further down.
    const buttons = within(sheet).getAllByRole("button").map((button) => button.textContent ?? "");
    const hours = buttons.filter((name) => name === "Add opening hours");
    expect(hours).toHaveLength(1);
    expect(buttons.indexOf("Add opening hours")).toBeLessThan(buttons.findIndex((name) => name.startsWith("New reservation")));

    await user.click(within(sheet).getByRole("button", { name: "Add opening hours" }));
    expect(await screen.findByText("Opens")).toBeInTheDocument();
  });

  it("tells someone who cannot add them that an admin has to, in a venue that has none", async () => {
    const { user } = show({ role: "write", services: [] });
    const sheet = await openSheet(user);

    expect(await within(sheet).findByText("Nothing can be booked until an admin adds the opening hours.")).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
  });
});
