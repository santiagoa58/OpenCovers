import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { act, render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: { data: null, isPending: false, error: null, refetch: vi.fn() } as Record<string, unknown> }));

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => session.current, signIn: { email: vi.fn() }, signUp: { email: vi.fn() } },
}));
// The stand-in shows the restaurants it finds in memory, as the real screens do before the server answers.
const seen = vi.hoisted(() => ({ restaurants: [] as string[] }));
vi.mock("@/components/dashboard", () => ({
  Dashboard: () => {
    const held = useQueryClient().getQueryData<{ venues: { name: string }[] }>(["venues"]);
    for (const venue of held?.venues ?? []) seen.restaurants.push(venue.name);
    return <p>dashboard</p>;
  },
}));

import App from "./App";
import { EMPTY_DRAFT, useFloorDraftStore } from "@/components/setup/floor-draft";
import { defer, isDeferred } from "@/lib/deferred";
import { toast } from "@/lib/toast";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/lib/theme-provider";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";

let queryClient: QueryClient;
const inApp = (ui: ReactElement) => (
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      {ui}
      <Toaster />
    </QueryClientProvider>
  </ThemeProvider>
);
function render(ui: ReactElement) {
  const view = renderBare(inApp(ui));
  return { ...view, rerender: (next: ReactElement) => view.rerender(inApp(next)) };
}

beforeEach(() => {
  session.current = { data: null, isPending: false, error: null, refetch: vi.fn() };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seen.restaurants = [];
});
afterEach(() => {
  toast.dismiss();
  useAssistantStore.setState({ open: false });
});

describe("App", () => {
  it("shows the sign-in screen when nobody is signed in and the server answered", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "OpenCovers" })).toBeInTheDocument();
    expect(screen.queryByText("Can't connect to OpenCovers")).not.toBeInTheDocument();
  });

  it("says the server cannot be reached, instead of showing sign-in, when the session could not be read", () => {
    session.current = { data: null, isPending: false, error: {}, refetch: vi.fn() };
    render(<App />);
    expect(screen.getByRole("alert")).toHaveTextContent("Can't connect to OpenCovers");
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("alert"));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("asks for the session again from Try again", async () => {
    const refetch = vi.fn();
    session.current = { data: null, isPending: false, error: { status: 502 }, refetch };
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the dashboard when there is a session, even if a later refresh failed", () => {
    session.current = { data: { user: { email: "a@b.co" } }, isPending: false, error: {}, refetch: vi.fn() };
    render(<App />);
    expect(screen.getByText("dashboard")).toBeInTheDocument();
  });

  describe("a floor layout that is being arranged", () => {
    const signedIn = (id: string) => ({ data: { user: { id, email: "a@b.co" } }, isPending: false, error: null, refetch: vi.fn() });
    const arrange = () => {
      useFloorDraftStore.getState().start("v1");
      useFloorDraftStore.getState().change("v1", { ...EMPTY_DRAFT, tables: { t1: { x: 40, y: 40, rotation: 0 } } });
    };
    beforeEach(() => useFloorDraftStore.getState().forget());

    it("is forgotten when the person signs out", () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      arrange();
      rerender(<App />);
      expect(useFloorDraftStore.getState().sessions.v1).toBeDefined();
      session.current = { data: null, isPending: false, error: null, refetch: vi.fn() };
      rerender(<App />);
      expect(useFloorDraftStore.getState().sessions).toEqual({});
    });

    it("is forgotten when another person signs in", () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      arrange();
      session.current = signedIn("u2");
      rerender(<App />);
      expect(useFloorDraftStore.getState().sessions).toEqual({});
    });

    it("waits while the session cannot be read, which is not a sign-out", () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      arrange();
      session.current = { data: null, isPending: false, error: {}, refetch: vi.fn() };
      rerender(<App />);
      expect(useFloorDraftStore.getState().sessions.v1).toBeDefined();
      session.current = signedIn("u1");
      rerender(<App />);
      expect(useFloorDraftStore.getState().sessions.v1).toBeDefined();
    });
  });
  describe("what one person read, on a device the next person will use", () => {
    const signedIn = (id: string) => ({ data: { user: { id, email: `${id}@b.co` } }, isPending: false, error: null, refetch: vi.fn() });
    const signedOut = () => ({ data: null, isPending: false, error: null, refetch: vi.fn() });
    // What a shift leaves in memory: the restaurants, a day of reservations, the account, and the restaurant open.
    const work = () => {
      queryClient.setQueryData(["venues"], { venues: [{ id: "v1", name: "La Taberna" }] });
      queryClient.setQueryData(["agenda", "v1", "2026-11-21"], { reservations: [{ id: "r1", guest: { name: "Maya Patel" } }] });
      queryClient.setQueryData(["account"], { account: { userId: "u1" } });
      useUiStore.setState({ venueId: "v1" });
    };
    const held = () => queryClient.getQueryCache().getAll().filter((query) => query.state.data !== undefined);

    it("is forgotten when they sign out: the lists, the notices, the restaurant that was open and the open assistant", async () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      work();
      useAssistantStore.setState({ open: true });
      act(() => void toast.success("Maya Patel seated at T3"));
      expect(await screen.findByText("Maya Patel seated at T3")).toBeInTheDocument();
      rerender(<App />);
      expect(held()).toHaveLength(3);

      session.current = signedOut();
      rerender(<App />);

      expect(held()).toEqual([]);
      expect(queryClient.getQueryCache().getAll()).toEqual([]);
      expect(useUiStore.getState().venueId).toBeNull();
      expect(JSON.parse(localStorage.getItem("opencovers-ui") ?? "{}").state.venueId).toBeNull();
      expect(useAssistantStore.getState().open).toBe(false);
      await vi.waitFor(() => expect(screen.queryByText("Maya Patel seated at T3")).not.toBeInTheDocument());
    });

    it("keeps what belongs to the device: the language and the time format", () => {
      useUiStore.setState({ locale: "es", timeFormat: "12h" });
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      work();
      session.current = signedOut();
      rerender(<App />);
      expect(useUiStore.getState()).toMatchObject({ locale: "es", timeFormat: "12h", venueId: null });
      useUiStore.setState({ timeFormat: "24h" });
    });

    it("is never shown to the next person, not even for one render, when they are signed in without a sign-out", () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      work();
      rerender(<App />);
      expect(seen.restaurants).toContain("La Taberna");
      seen.restaurants = [];

      session.current = signedIn("u2");
      rerender(<App />);

      expect(screen.getByText("dashboard")).toBeInTheDocument();
      expect(seen.restaurants).toEqual([]);
      expect(held()).toEqual([]);
      expect(useUiStore.getState().venueId).toBeNull();
    });

    it("is kept for the same person: a session read again, or one that could not be read, forgets nothing", () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      work();
      session.current = signedIn("u1");
      rerender(<App />);
      session.current = { data: null, isPending: false, error: {}, refetch: vi.fn() };
      rerender(<App />);
      session.current = { data: null, isPending: true, error: null, refetch: vi.fn() };
      rerender(<App />);
      session.current = signedIn("u1");
      rerender(<App />);
      expect(held()).toHaveLength(3);
      expect(useUiStore.getState().venueId).toBe("v1");
    });

    it("does not send a change that still waited for Undo in the name of whoever is signed in next, and says so", async () => {
      session.current = signedIn("u1");
      const { rerender } = render(<App />);
      const send = vi.fn(() => Promise.resolve());
      act(() => defer({ id: "cancel:r1", kind: "cancel", target: "r1", message: "Maya Patel's reservation cancelled", send }));
      expect(isDeferred("cancel:r1")).toBe(true);

      session.current = signedOut();
      rerender(<App />);

      expect(isDeferred("cancel:r1")).toBe(false);
      expect(await screen.findByText("You were signed out before your last change was saved. Make it again.")).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(send).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(screen.queryByText("Maya Patel's reservation cancelled")).not.toBeInTheDocument());
    });
  });
});
