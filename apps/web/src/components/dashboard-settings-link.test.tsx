import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { ThemeProvider } from "@/lib/theme-provider";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useNavigation } from "./layout/navigation";

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { email: "ana@example.com" } } }), signOut: vi.fn() },
}));

// The empty states of these screens link to Settings; stand in for them with the same calls.
vi.mock("./agenda/agenda-view", () => ({
  AgendaView: () => {
    const nav = useNavigation();
    return (
      <>
        <button type="button" onClick={() => nav?.goTo("setup", "services")}>link services</button>
        <button type="button" onClick={() => nav?.goTo("setup", "room")}>link room</button>
        <button type="button" onClick={() => nav?.goTo("setup", "developers")}>link developers</button>
      </>
    );
  },
}));

import { Dashboard } from "./dashboard";

const venues = (role: string) => ({ venues: [{ id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role }] });
const scroll = vi.fn();

function show(role: string) {
  // These tests intentionally exercise links from the Agenda empty state.
  if (!window.location.search) window.history.replaceState(null, "", "/?view=agenda");
  mockApi({
    "GET /v1/venues": { body: venues(role) },
    "GET /v1/venues/v1/tables": { body: { tables: [] } },
    "GET /v1/venues/v1/services": { body: { services: [] } },
  });
  Element.prototype.scrollIntoView = scroll;
  renderWithApp(
    <ThemeProvider>
      <Dashboard />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  scroll.mockClear();
  useUiStore.setState({ venueId: "v1" });
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  resetApiMocks();
});

describe("links into Settings sections", () => {
  it("opens Tables & hours and scrolls to the services card", async () => {
    const user = userEvent.setup();
    show("admin");
    await user.click(await screen.findByRole("button", { name: "link services" }));
    expect(await screen.findByRole("tab", { name: "Tables & hours", selected: true })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=setup&section=room");
    await waitFor(
      () => expect(scroll.mock.contexts.some((el) => (el as HTMLElement).id === "settings-services")).toBe(true),
      { timeout: 2_000 },
    );
  });

  it("opens Tables & hours from the floor plan link", async () => {
    const user = userEvent.setup();
    show("write");
    await user.click(await screen.findByRole("button", { name: "link room" }));
    expect(await screen.findByRole("tab", { name: "Tables & hours", selected: true })).toBeInTheDocument();
  });

  it("falls back to the first tab when the role cannot see the target section", async () => {
    const user = userEvent.setup();
    show("write");
    await user.click(await screen.findByRole("button", { name: "link developers" }));
    expect(await screen.findByRole("tab", { name: "Tables & hours", selected: true })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Extras" })).not.toBeInTheDocument();
  });

  it("opens the API keys row of Extras from a link to what used to be the Developers tab", async () => {
    const user = userEvent.setup();
    show("admin");
    await user.click(await screen.findByRole("button", { name: "link developers" }));
    expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=setup&section=developers");
    expect(screen.getByRole("button", { name: /API keys/ })).toHaveAttribute("aria-expanded", "true");
    await waitFor(
      () => expect(scroll.mock.contexts.some((el) => (el as HTMLElement).id === "settings-developers")).toBe(true),
      { timeout: 2_000 },
    );
  });

  it("opens Settings on the section named in the address after a reload, an old name included", async () => {
    window.history.replaceState(null, "", "/?section=online");
    show("admin");
    expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Online booking page/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("opens the Appearance tab from the last item of the top-bar theme menu", async () => {
    const user = userEvent.setup();
    show("write");
    await screen.findByRole("button", { name: "link services" });
    // The top bar's menu; the More sheet holds a second one, closed.
    await user.click(screen.getAllByRole("button", { name: "Appearance" })[0]);
    await user.click(await screen.findByRole("menuitem", { name: "All appearance settings" }));
    expect(await screen.findByRole("tab", { name: "Appearance", selected: true })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=setup&section=appearance");
    expect(screen.getByText("This device only")).toBeInTheDocument();
  });
});
