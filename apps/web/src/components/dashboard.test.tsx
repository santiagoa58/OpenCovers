import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { ThemeProvider } from "@/lib/theme-provider";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { name: "Ana Núñez", email: "ana@example.com" } } }),
    signOut: vi.fn(),
  },
}));

// The screens are not what is tested here, only the page around them.
vi.mock("./agenda/agenda-view", () => ({ AgendaView: () => <p>AgendaView</p> }));
vi.mock("./preshift/pre-shift-view", () => ({ PreShiftView: () => <p>PreShiftView</p> }));
// The floor stand-in keeps something typed and reads its restaurant, to show what a change of restaurant does to both.
const opened = vi.hoisted(() => ({ floors: [] as string[] }));
vi.mock("./floor/floor-view", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    FloorView: ({ venueId }: { venueId: string }) => {
      opened.floors.push(venueId);
      useQuery({ queryKey: ["floor", venueId, "live"], queryFn: () => ({ of: venueId }) });
      return (
        <>
          <p>FloorView</p>
          <p>floor of {venueId}</p>
          <input aria-label="Find a guest" />
        </>
      );
    },
  };
});
vi.mock("./availability/availability-view", () => ({ AvailabilityView: () => <p>AvailabilityView</p> }));
vi.mock("./waitlist/waitlist-view", () => ({ WaitlistView: () => <p>WaitlistView</p> }));
vi.mock("./pacing/pacing-view", () => ({ PacingView: () => <p>PacingView</p> }));
vi.mock("./setup/setup-view", () => ({ SetupView: () => <p>SetupView</p> }));
vi.mock("./team/team-view", () => ({ TeamView: () => <p>TeamView</p> }));

import { Dashboard } from "./dashboard";
import { authClient } from "@/lib/auth-client";
import { defer, setUndoWindow } from "@/lib/deferred";

const VENUES = { venues: [{ id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role: "admin" }] };

beforeEach(() => {
  useUiStore.setState({ venueId: "v1" });
  mockApi({ "GET /v1/venues": { body: VENUES } });
});
afterEach(() => {
  resetApiMocks();
    window.history.replaceState(null, "", "/");
  document.title = "OpenCovers";
});

describe("Dashboard accessibility", () => {
  it("puts the screen and the venue in the title of the page, and changes it with the screen", async () => {
    const user = userEvent.setup();
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.title).toBe("Floor · La Taberna · OpenCovers"));

    await user.click(screen.getAllByRole("button", { name: "Waitlist" })[0]);
    await waitFor(() => expect(document.title).toBe("Waitlist · La Taberna · OpenCovers"));
    await user.click(screen.getAllByRole("button", { name: "Settings" })[0]);
    await waitFor(() => expect(document.title).toBe("Settings · La Taberna · OpenCovers"));
  });

  it("goes back to the plain title when the dashboard goes away", async () => {
    const { unmount } = renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.title).toContain("La Taberna"));
    unmount();
    expect(document.title).toBe("OpenCovers");
  });

  it("offers a button to skip the navigation, as the first thing the keyboard reaches", async () => {
    const user = userEvent.setup();
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await screen.findByText("FloorView");

    await user.tab();

    expect(screen.getByRole("button", { name: "Skip to content" })).toHaveFocus();
  });

  it("moves the focus to the main content from that button, without changing the address", async () => {
    const user = userEvent.setup();
    const before = window.location.hash;
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await screen.findByText("FloorView");

    await user.click(screen.getByRole("button", { name: "Skip to content" }));

    expect(screen.getByRole("main")).toHaveFocus();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(window.location.hash).toBe(before);
  });

  it("says the venues could not be loaded, instead of offering to create a first one", async () => {
    mockApi({ "GET /v1/venues": { status: 500, body: { code: "transient" } } });
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    expect(await screen.findByText("Couldn't load your restaurants.")).toBeInTheDocument();
    expect(screen.queryByText("No restaurants yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add your restaurant/ })).not.toBeInTheDocument();
  });
  it("restores each dashboard tab directly from the URL after loading", async () => {
    const screens = [
      ["agenda", "AgendaView"],
      ["floor", "FloorView"],
      ["availability", "AvailabilityView"],
      ["waitlist", "WaitlistView"],
      ["setup", "SetupView"],
      ["team", "TeamView"],
    ];
    for (const [view, content] of screens) {
      window.history.replaceState(null, "", `/?view=${view}`);
      const { unmount } = renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
      expect(await screen.findByText(content)).toBeInTheDocument();
      unmount();
    }
  });

  it("writes tab changes to the URL and restores them on browser navigation", async () => {
    const user = userEvent.setup();
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    expect(await screen.findByText("FloorView")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Agenda" })[0]);
    expect(await screen.findByText("AgendaView")).toBeInTheDocument();
    expect(window.location.search).toBe("?view=agenda");

    act(() => {
      window.history.replaceState(null, "", "/?view=availability&date=2026-11-20&party=3");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByText("AvailabilityView")).toBeInTheDocument();
  });

  it("keeps the free times at their address, titled for what they are, though no menu lists them", async () => {
    window.history.replaceState(null, "", "/?view=availability&date=2026-11-20&party=3");
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    expect(await screen.findByText("AvailabilityView")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Free times · La Taberna · OpenCovers"));

    // Neither the sidebar nor the bar along the bottom names the screen, and neither lights another one for it.
    expect(screen.queryByRole("button", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Free times" })).not.toBeInTheDocument();
    for (const item of screen.getAllByRole("button")) expect(item).not.toHaveAttribute("aria-current");
  });

  it("opens the days to plan from Plan, and the plan of a day over them, which Close goes back to", async () => {
    mockApi({
      "GET /v1/venues": { body: VENUES },
      "GET /v1/venues/v1/reservations/search": { body: { reservations: [] } },
    });
    const user = userEvent.setup();
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    await screen.findByText("FloorView");
    await user.click(screen.getAllByRole("button", { name: "Plan" })[0]);
    expect(await screen.findByRole("heading", { name: "Seating plans" })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=plan");
    await waitFor(() => expect(document.title).toBe("Plan · La Taberna · OpenCovers"));
    for (const item of screen.getAllByRole("button", { name: "Plan" })) expect(item).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("button", { name: "Plan this day" }));
    expect(await screen.findByTestId("seating-plan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByRole("heading", { name: "Seating plans" })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=plan");
  });

  it("does not offer Plan to someone who can only read, and shows the floor for its address", async () => {
    mockApi({ "GET /v1/venues": { body: { venues: [{ ...VENUES.venues[0], role: "read" }] } } });
    window.history.replaceState(null, "", "/?view=plan");
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    expect(await screen.findByText("FloorView")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Plan" })).not.toBeInTheDocument();
  });
});

describe("Dashboard and the restaurant that is open", () => {
  const TWO = {
    venues: [
      { id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role: "admin" },
      { id: "v2", name: "Casa Lola", timezone: "Europe/Madrid", role: "admin" },
    ],
  };

  it("starts every screen again for another restaurant and drops what was read of the one before", async () => {
    mockApi({ "GET /v1/venues": { body: TWO } });
    const user = userEvent.setup();
    const { queryClient } = renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    expect(await screen.findByText("floor of v1")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Find a guest" }), "Maya");
    await waitFor(() => expect(queryClient.getQueryData(["floor", "v1", "live"])).toEqual({ of: "v1" }));

    act(() => useUiStore.getState().setVenue("v2"));

    expect(await screen.findByText("floor of v2")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Find a guest" })).toHaveValue("");
    await waitFor(() => expect(queryClient.getQueryData(["floor", "v2", "live"])).toEqual({ of: "v2" }));
    expect(queryClient.getQueryCache().find({ queryKey: ["floor", "v1", "live"] })).toBeUndefined();
    expect(queryClient.getQueryData(["venues"])).toEqual(TWO);
  });

  it("signs out from the account menu, after sending the change that still waited for Undo", async () => {
    const previous = setUndoWindow(0);
    const order: string[] = [];
    vi.mocked(authClient.signOut).mockImplementation((async () => void order.push("sign out")) as never);
    const user = userEvent.setup();
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    await screen.findByText("floor of v1");
    act(() => defer({ id: "cancel:r1", kind: "cancel", target: "r1", message: "Reservation cancelled", send: async () => void order.push("cancel sent") }));

    await user.click(screen.getByRole("button", { name: "Account menu AN" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    await waitFor(() => expect(order).toEqual(["cancel sent", "sign out"]));
    setUndoWindow(previous);
  });

  it("opens no screen on a restaurant this browser remembers but the person does not have", async () => {
    useUiStore.setState({ venueId: "someone-elses" });
    opened.floors = [];
    const api = mockApi({ "GET /v1/venues": { body: VENUES } });
    renderWithApp(<ThemeProvider><Dashboard /></ThemeProvider>);
    expect(await screen.findByText("floor of v1")).toBeInTheDocument();
    expect(opened.floors).not.toContain("someone-elses");
    expect(useUiStore.getState().venueId).toBe("v1");
    expect(api.requests.every((request) => !request.path.includes("someone-elses"))).toBe(true);
  });
});
