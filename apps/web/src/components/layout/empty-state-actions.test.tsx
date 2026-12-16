import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/api";
import { AgendaView } from "../agenda/agenda-view";
import { AvailabilityView } from "../availability/availability-view";
import { FloorView } from "../floor/floor-view";
import { PacingView } from "../pacing/pacing-view";
import { NavigationProvider } from "./navigation";

// Every call answers with an empty venue: no tables, no floor items, no opening hours.
function emptyVenue() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      const body = u.includes("/layouts")
        ? { version: 0, layouts: [], schedules: [], extraTables: [], choices: [], on: { layoutId: null, changed: false, reason: "normal", until: null }, needTable: [], undo: null }
        : u.includes("/floor-items")
        ? { items: [] }
        : u.includes("/floor")
          ? { tables: [] }
          : u.includes("/pacing")
            ? { pacing: [] }
            : u.includes("/availability")
              ? { availability: {} }
              : u.includes("/services")
                ? { services: [] }
                : u.includes("/reservations")
                  ? { reservations: [] }
                  : u.endsWith("/venues")
                    ? { venues: [] }
                    : {};
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

function show(view: ReactElement, nav?: { role?: Role; goTo: () => void }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      {nav ? <NavigationProvider value={nav}>{view}</NavigationProvider> : view}
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("the empty state of Floor plan", () => {
  const view = () => <FloorView venueId="v1" />;

  it("takes an admin to the right place in Settings", async () => {
    emptyVenue();
    const goTo = vi.fn();
    const user = userEvent.setup();
    show(view(), { role: "admin", goTo });
    expect(await screen.findByText("No tables yet")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add tables" }));

    expect(goTo).toHaveBeenCalledExactlyOnceWith("setup", "room");
  });

  // Tables are added by an admin only, so a write role is offered no button the engine would refuse.
  it.each<Role>(["write", "read"])("offers nothing to a %s role, which cannot add tables", async (role) => {
    emptyVenue();
    show(view(), { role, goTo: vi.fn() });
    expect(await screen.findByText("No tables yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add tables" })).not.toBeInTheDocument();
  });

  it("offers nothing while the role is not known yet", async () => {
    emptyVenue();
    show(view(), { goTo: vi.fn() });
    expect(await screen.findByText("No tables yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add tables" })).not.toBeInTheDocument();
  });

  it("offers nothing outside the dashboard, where there is nowhere to go", async () => {
    emptyVenue();
    show(view());
    expect(await screen.findByText("No tables yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add tables" })).not.toBeInTheDocument();
  });
});

// Without opening hours nothing can be booked, so every screen that would list times says so and lets the
// person who may add them do it right there.
const NO_HOURS: [string, () => ReactElement][] = [
  ["Free times", () => <AvailabilityView venueId="v1" />],
  ["Booking load", () => <PacingView venueId="v1" date="2026-11-21" time="17:00" onSelectTime={() => {}} />],
  ["Agenda", () => <AgendaView venueId="v1" />],
];

describe.each(NO_HOURS)("%s in a venue without opening hours", (_name, view) => {
  it("lets an admin add them in place, without leaving the screen", async () => {
    emptyVenue();
    const goTo = vi.fn();
    const user = userEvent.setup();
    show(view(), { role: "admin", goTo });
    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing can be booked until you add your hours, such as lunch or dinner.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add opening hours" }));

    const form = await screen.findByRole("dialog");
    expect(within(form).getByText("Opens")).toBeInTheDocument();
    expect(goTo).not.toHaveBeenCalled();
  });

  // The engine lets only an admin change opening hours, so nobody else is offered a form it would refuse.
  it.each<Role | undefined>(["write", "read", undefined])("tells a %s role who can add them", async (role) => {
    emptyVenue();
    show(view(), { role, goTo: vi.fn() });
    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing can be booked until an admin adds the opening hours.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
  });

  it("offers no button outside the dashboard, where the role is not known", async () => {
    emptyVenue();
    show(view());
    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
  });
});
