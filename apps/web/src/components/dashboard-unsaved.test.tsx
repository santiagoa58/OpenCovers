import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { ThemeProvider } from "@/lib/theme-provider";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useNavigation } from "./layout/navigation";
import { useUnsavedGuard } from "./setup/use-unsaved-guard";

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { email: "ana@example.com" } } }), signOut: vi.fn() },
}));
vi.mock("./agenda/agenda-view", () => ({ AgendaView: () => <p>AgendaView</p> }));
// Stands in for a card of Settings with something typed that is not saved.
vi.mock("./setup/setup-view", () => ({
  SetupView: () => {
    useUnsavedGuard(true);
    const nav = useNavigation();
    return (
      <>
        <p>SetupView</p>
        <button type="button" onClick={() => nav?.goTo("agenda", undefined, { date: "2030-05-10" })}>open a day</button>
      </>
    );
  },
}));

import { Dashboard } from "./dashboard";

beforeEach(() => {
  window.history.replaceState(null, "", "/?view=setup");
  useUiStore.setState({ venueId: "v1" });
  mockApi({ "GET /v1/venues": { body: { venues: [{ id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role: "admin" }] } } });
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  resetApiMocks();
});

describe("leaving Settings with changes that are not saved", () => {
  it("asks first, stays on a request to keep editing, and leaves on a request to leave", async () => {
    const user = userEvent.setup();
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await screen.findByText("SetupView");
    await user.click(screen.getAllByRole("link", { name: "Agenda" })[0]);
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=setup");

    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Leave without saving?" })).not.toBeInTheDocument());
    expect(screen.getByText("SetupView")).toBeInTheDocument();

    await user.click(screen.getAllByRole("link", { name: "Agenda" })[0]);
    await user.click(await screen.findByRole("button", { name: "Leave without saving" }));
    expect(await screen.findByText("AgendaView")).toBeInTheDocument();
  });

  it("keeps the day a screen was asked to open on until the question is answered", async () => {
    const user = userEvent.setup();
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "open a day" }));
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
    expect(window.location.search).toBe("?view=setup");
    await user.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(await screen.findByText("AgendaView")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("date")).toBe("2030-05-10");
  });

  it("asks the browser to confirm closing the page while something is not saved", async () => {
    renderWithApp(
      <ThemeProvider>
        <Dashboard />
      </ThemeProvider>,
    );
    await screen.findByText("SetupView");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
  });
});
