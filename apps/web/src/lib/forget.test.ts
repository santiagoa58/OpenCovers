import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ signOut: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth-client", () => ({ authClient: auth }));

import { defer, isDeferred, setUndoWindow } from "./deferred";
import { forgetVenue, signOut } from "./forget";
import { toast } from "./toast";
import { toast as sonner } from "sonner";

describe("signing out from the menu", () => {
  let previous: number;
  beforeEach(() => {
    previous = setUndoWindow(0);
    auth.signOut.mockClear();
  });
  afterEach(() => void setUndoWindow(previous));

  it("sends a change that still waits for Undo before the sign-out, so the server still takes it", async () => {
    const order: string[] = [];
    auth.signOut.mockImplementation(async () => void order.push("sign out"));
    const onSent = vi.fn();
    defer({
      id: "cancel:r1",
      kind: "cancel",
      target: "r1",
      message: "Reservation cancelled",
      send: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push("cancel sent");
      },
      onSent,
    });

    await signOut();

    expect(order).toEqual(["cancel sent", "sign out"]);
    expect(onSent).toHaveBeenCalledOnce();
    expect(isDeferred("cancel:r1")).toBe(false);
  });

  it("signs out even when the change that waited is refused", async () => {
    const onFailed = vi.fn();
    defer({ id: "cancel:r1", kind: "cancel", target: "r1", message: "Reservation cancelled", send: () => Promise.reject(new Error("refused")), onFailed });
    await signOut();
    expect(onFailed).toHaveBeenCalledOnce();
    expect(auth.signOut).toHaveBeenCalledOnce();
  });
});

describe("a sign-out that did not happen", () => {
  // In braces: a function returned from `beforeEach` is run as its cleanup, and `mockReset` returns the mock.
  beforeEach(() => {
    auth.signOut.mockReset();
  });
  afterEach(() => void sonner.dismiss());

  it("is said, with what to check, when nothing answered", async () => {
    const error = vi.spyOn(toast, "error");
    auth.signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    await signOut();
    expect(error).toHaveBeenCalledWith("Couldn't sign you out. Check your connection and try again.");
    error.mockRestore();
  });

  it("is said when the sign-in service refuses", async () => {
    const error = vi.spyOn(toast, "error");
    auth.signOut.mockResolvedValue({ error: { status: 500 } } as never);
    await signOut();
    expect(error).toHaveBeenCalledWith("Couldn't sign you out. Try again in a moment.");
    error.mockRestore();
  });

  it("says nothing when it worked", async () => {
    const error = vi.spyOn(toast, "error");
    auth.signOut.mockResolvedValue({ data: { success: true }, error: null } as never);
    await signOut();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("leaving one restaurant for another", () => {
  it("drops what was read of the restaurant left, and nothing else", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["venues"], { venues: [] });
    queryClient.setQueryData(["account"], { account: { userId: "u1" } });
    queryClient.setQueryData(["agenda", "v1", "2026-11-21"], { reservations: [] });
    queryClient.setQueryData(["floor", "v1", "live"], { tables: [] });
    queryClient.setQueryData(["reservation", "v1", "r1"], { id: "r1" });
    queryClient.setQueryData(["agenda", "v2", "2026-11-21"], { reservations: [] });

    forgetVenue(queryClient, "v1");

    expect(queryClient.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([
      ["venues"],
      ["account"],
      ["agenda", "v2", "2026-11-21"],
    ]);
  });
});
