import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useArrival } from "./use-arrival";

describe("useArrival", () => {
  it("fades in what comes after a wait", () => {
    const { result, rerender } = renderHook(({ waiting }) => useArrival(waiting), { initialProps: { waiting: true } });
    expect(result.current).toBeUndefined();
    rerender({ waiting: false });
    expect(result.current).toBe("animate-fade");
  });

  it("just shows what was there from the start", () => {
    const { result, rerender } = renderHook(({ waiting }) => useArrival(waiting), { initialProps: { waiting: false } });
    expect(result.current).toBeUndefined();
    rerender({ waiting: false });
    expect(result.current).toBeUndefined();
  });

  it("starts over for a new subject: one already at hand just shows, one waited for fades in", () => {
    const { result, rerender } = renderHook(({ waiting, subject }) => useArrival(waiting, subject), {
      initialProps: { waiting: true, subject: "a" },
    });
    rerender({ waiting: false, subject: "a" });
    expect(result.current).toBe("animate-fade");
    rerender({ waiting: false, subject: "b" });
    expect(result.current).toBeUndefined();
    rerender({ waiting: true, subject: "c" });
    rerender({ waiting: false, subject: "c" });
    expect(result.current).toBe("animate-fade");
  });
});
