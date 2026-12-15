import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import {
  defer,
  flushDeferred,
  flushDeferredChange,
  isDeferred,
  pendingTargets,
  resetDeferred,
  setUndoWindow,
  undoDeferred,
  UNDO_WINDOW_MS,
} from "./deferred";

function change(overrides: Partial<Parameters<typeof defer>[0]> = {}) {
  return {
    id: "reservation:r1",
    kind: "cancel",
    target: "r1",
    message: "Cancelled",
    send: vi.fn(async () => "answer"),
    onUndo: vi.fn(),
    onSent: vi.fn(),
    onFailed: vi.fn(),
    ...overrides,
  };
}

describe("changes that wait for Undo", () => {
  let previous: number;
  beforeEach(() => {
    vi.useFakeTimers();
    previous = setUndoWindow(UNDO_WINDOW_MS);
  });
  afterEach(() => {
    resetDeferred();
    setUndoWindow(previous);
    vi.useRealTimers();
    toast.dismiss();
  });

  it("gives the person six seconds", () => {
    expect(UNDO_WINDOW_MS).toBe(6000);
  });

  it("sends nothing until the window closes, then sends once", async () => {
    const c = change();
    defer(c);
    expect(isDeferred(c.id)).toBe(true);
    expect(pendingTargets("cancel")).toEqual(["r1"]);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS - 1);
    expect(c.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(c.send).toHaveBeenCalledTimes(1);
    expect(c.send).toHaveBeenCalledWith({ keepalive: false });
    expect(c.onSent).toHaveBeenCalledWith("answer");
    expect(isDeferred(c.id)).toBe(false);
    expect(pendingTargets("cancel")).toEqual([]);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    expect(c.send).toHaveBeenCalledTimes(1);
  });

  it("sends nothing at all after Undo", async () => {
    const c = change();
    defer(c);
    expect(undoDeferred(c.id)).toBe(true);
    expect(c.onUndo).toHaveBeenCalledTimes(1);
    expect(isDeferred(c.id)).toBe(false);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS * 2);
    expect(c.send).not.toHaveBeenCalled();
    expect(c.onSent).not.toHaveBeenCalled();
    expect(undoDeferred(c.id)).toBe(false);
  });

  it("tells the caller when the server refuses, so the screen can put the record back", async () => {
    const failure = new Error("no");
    const c = change({ send: vi.fn(async () => Promise.reject(failure)) });
    defer(c);
    await flushDeferredChange(c.id);
    expect(c.onFailed).toHaveBeenCalledWith(failure);
    expect(c.onSent).not.toHaveBeenCalled();
    expect(isDeferred(c.id)).toBe(false);
  });

  it("sends the first change at once when the same record is changed again", async () => {
    const first = change();
    const second = change();
    defer(first);
    defer(second);
    await vi.advanceTimersByTimeAsync(0);
    expect(first.send).toHaveBeenCalledTimes(1);
    expect(second.send).not.toHaveBeenCalled();
    expect(isDeferred(second.id)).toBe(true);
  });

  it("keeps the kinds apart", () => {
    defer(change());
    defer(change({ id: "waitlist:w1", kind: "remove", target: "w1" }));
    expect(pendingTargets("cancel")).toEqual(["r1"]);
    expect(pendingTargets("remove")).toEqual(["w1"]);
  });

  it("sends everything that waits when the page goes away, asking the request to outlive it", async () => {
    const a = change();
    const b = change({ id: "waitlist:w1", kind: "remove", target: "w1" });
    defer(a);
    defer(b);
    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.send).toHaveBeenCalledWith({ keepalive: true });
    expect(b.send).toHaveBeenCalledWith({ keepalive: true });
  });

  it("sends everything that waits when the page is hidden", async () => {
    const c = change();
    defer(c);
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    state.mockRestore();
    expect(c.send).toHaveBeenCalledWith({ keepalive: true });
  });

  it("holds a change for the test to send when the window is 0", async () => {
    setUndoWindow(0);
    const c = change();
    defer(c);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.send).not.toHaveBeenCalled();
    await flushDeferred();
    expect(c.send).toHaveBeenCalledTimes(1);
  });
});
