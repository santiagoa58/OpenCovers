import { afterEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { elapsed, nowTime, setVenueTimezone, shiftIso, shortDay, todayIso, toIsoDate } from "./date";

describe("the venue's clock", () => {
  afterEach(() => {
    setVenueTimezone(undefined);
    vi.useRealTimers();
  });

  it("reads today and now in the venue's time zone once it is known", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Noon in UTC: already the 17th on Kiritimati (UTC+14), still the small hours of the 16th in Pago Pago (UTC-11).
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    setVenueTimezone("Pacific/Kiritimati");
    expect(todayIso()).toBe("2026-12-17");
    expect(nowTime()).toBe("02:00");
    setVenueTimezone("Pacific/Pago_Pago");
    expect(todayIso()).toBe("2026-12-16");
    expect(nowTime()).toBe("01:00");
  });

  it("falls back to the device's own day without a venue", () => {
    expect(todayIso()).toBe(toIsoDate(new Date()));
  });
});

describe("shiftIso", () => {
  it("crosses month and year boundaries", () => {
    expect(shiftIso("2026-11-30", 1)).toBe("2026-12-01");
    expect(shiftIso("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftIso("2026-03-29", 1)).toBe("2026-03-30");
  });
});

describe("elapsed", () => {
  it("shortens a wait to minutes, hours or days", () => {
    const now = Date.parse("2026-11-18T12:00:00Z");
    const ago = (min: number) => new Date(now - min * 60000).toISOString();
    expect(elapsed(ago(0), now)).toBe("under 1 min");
    expect(elapsed(ago(12), now)).toBe("12 min");
    expect(elapsed(ago(65), now)).toBe("1 h 5 min");
    expect(elapsed(ago(120), now)).toBe("2 h");
    expect(elapsed(ago(60 * 49), now)).toBe("2 d");
    expect(elapsed(ago(-5), now)).toBe("under 1 min");
  });
});

describe("shortDay", () => {
  afterEach(() => useUiStore.setState({ locale: "en" }));
  const now = new Date("2026-12-16T12:00:00");

  it("names the day short, in the language of the app, without the year of this year", () => {
    expect(shortDay("2026-12-24T12:00:00", now)).toBe("Thu, Dec 24");
    useUiStore.setState({ locale: "es" });
    expect(shortDay("2026-12-24T12:00:00", now)).toBe("jue, 24 dic");
  });

  it("adds the year of another year", () => {
    expect(shortDay("2027-01-02T12:00:00", now)).toBe("Sat, Jan 2, 2027");
  });
});
