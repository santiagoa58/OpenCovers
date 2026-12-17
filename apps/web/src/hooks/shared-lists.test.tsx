import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, resetApiMocks } from "@/test/mock-api";
import { useAgenda } from "./use-agenda";
import { useWaitlist } from "./use-waitlist";

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
  resetApiMocks();
});

describe("what the team changes from other devices", () => {
  it("reads the bookings of a day again every 20 seconds, so one deleted elsewhere does not stay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = mockApi({ "GET /v1/venues/v1/agenda": { body: { reservations: [] } } });
    renderHook(() => useAgenda("v1", "2026-12-18"), { wrapper });
    await waitFor(() => expect(server.calls("GET", "/v1/venues/v1/agenda")).toHaveLength(1));

    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await waitFor(() => expect(server.calls("GET", "/v1/venues/v1/agenda")).toHaveLength(2));
  });

  it("reads them again when the window is come back to, without waiting", async () => {
    const server = mockApi({ "GET /v1/venues/v1/agenda": { body: { reservations: [] } }, "GET /v1/venues/v1/waitlist": { body: { entries: [] } } });
    renderHook(() => [useAgenda("v1", "2026-12-18"), useWaitlist("v1")], { wrapper });
    await waitFor(() => expect(server.requests).toHaveLength(2));

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(server.calls("GET", "/v1/venues/v1/agenda")).toHaveLength(2));
    expect(server.calls("GET", "/v1/venues/v1/waitlist")).toHaveLength(2);
  });
});
