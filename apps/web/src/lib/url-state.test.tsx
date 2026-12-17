import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "./date";
import { setUrlParams, useFloorMoment, useUrlDate, useUrlParam, useUrlPartySize } from "./url-state";

describe("URL state", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("hydrates dates, time and party size from the address after reload", () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=17%3A30&party=4");
    const { result, unmount } = renderHook(() => ({
      view: useUrlParam("view"),
      date: useUrlDate()[0],
      time: useFloorMoment().time,
      party: useUrlPartySize()[0],
    }));
    expect(result.current).toEqual({ view: "floor", date: "2026-11-20", time: "17:30", party: 4 });
    unmount();
    const reloaded = renderHook(() => useUrlDate());
    expect(reloaded.result.current[0]).toBe("2026-11-20");
  });

  it("updates multiple filters atomically and keeps unrelated URL parameters", () => {
    window.history.replaceState(null, "", "/?view=floor&section=room#invitation");
    const { result } = renderHook(() => [useUrlDate()[0], useFloorMoment().time]);
    act(() => setUrlParams({ date: "2026-11-21", time: "18:15" }));
    expect(result.current).toEqual(["2026-11-21", "18:15"]);
    expect(window.location.search).toContain("view=floor");
    expect(window.location.search).toContain("section=room");
    expect(window.location.hash).toBe("#invitation");
  });

  it("subscribes to browser Back/Forward and ignores invalid filters", () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=17%3A30");
    const { result } = renderHook(() => ({
      view: useUrlParam("view"), date: useUrlDate()[0], time: useFloorMoment().time, party: useUrlPartySize()[0],
    }));
    act(() => setUrlParams({ view: "availability", party: "5" }));
    expect(result.current.view).toBe("availability");
    expect(result.current.party).toBe(5);
    act(() => {
      window.history.replaceState(null, "", "/?view=floor&date=2026-11-20&time=17%3A30");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current).toMatchObject({ view: "floor", date: "2026-11-20", time: "17:30", party: 2 });
    act(() => setUrlParams({ date: "2026-13-55", time: "35:55", party: "-5" }));
    expect(result.current.date).not.toBe("2026-13-55");
    expect(result.current.time).not.toBe("35:55");
    expect(result.current.party).toBe(2);
  });
  it("replaces time changes without stacking browser history entries", () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A30#main");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const { result } = renderHook(() => useFloorMoment());

    act(() => result.current.setTime("16:45"));
    act(() => result.current.setTime("16:46"));
    act(() => result.current.setTime("17:00"));
    expect(result.current.time).toBe("17:00");
    expect(new URLSearchParams(window.location.search).get("date")).toBe("2026-11-21");
    expect(window.location.hash).toBe("#main");
    expect(replace).toHaveBeenCalledTimes(3);
    expect(push).not.toHaveBeenCalled();

    act(() => result.current.setTime("not-a-time"));
    expect(result.current.time).toBe("17:00");
    expect(replace).toHaveBeenCalledTimes(3);
  });

  it("starts another day from its own time: the time picked for the day before does not go along", () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A30");
    const { result } = renderHook(() => useFloorMoment());
    expect(result.current).toMatchObject({ pinned: true, time: "16:30" });
    act(() => result.current.setDate("2026-11-22"));
    expect(result.current).toMatchObject({ date: "2026-11-22", pinned: false });
    expect(new URLSearchParams(window.location.search).get("time")).toBeNull();
  });

  it("is live without a time, follows the clock and leaves the address alone", () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 21, 19, 58, 50) });
    window.history.replaceState(null, "", "/?view=floor");
    const replace = vi.spyOn(window.history, "replaceState");
    const { result } = renderHook(() => useFloorMoment());
    expect(result.current).toMatchObject({ live: true, date: "2026-11-21", time: "19:58", today: "2026-11-21" });
    act(() => vi.advanceTimersByTime(90_000));
    expect(result.current.time).toBe("20:00");
    expect(window.location.search).toBe("?view=floor");
    expect(replace).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("uses the venue's clock, not the device's, for the live day and time", () => {
    vi.useFakeTimers({ now: new Date("2026-11-22T02:30:00Z") });
    const { result } = renderHook(() => useFloorMoment("America/New_York"));
    expect(result.current).toMatchObject({ live: true, date: "2026-11-21", time: "21:30" });
    vi.useRealTimers();
  });

  it("is a planning snapshot with a time or on another day, and goes back to live in one step", () => {
    window.history.replaceState(null, "", "/?view=floor&date=2026-11-21&time=16%3A30");
    const { result } = renderHook(() => useFloorMoment());
    expect(result.current).toMatchObject({ live: false, date: "2026-11-21", time: "16:30" });
    act(() => result.current.goLive());
    expect(result.current.live).toBe(true);
    expect(result.current.date).toBe(todayIso());
    expect(window.location.search).toBe("?view=floor");

    act(() => result.current.setDate("2031-01-05"));
    expect(result.current).toMatchObject({ live: false, date: "2031-01-05" });
    act(() => result.current.setTime("12:00"));
    expect(result.current).toMatchObject({ live: false, time: "12:00" });
  });
});
