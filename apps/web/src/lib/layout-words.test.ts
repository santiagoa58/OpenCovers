import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Layouts } from "./api";
import { setVenueTimezone } from "./date";
import { whyText } from "./layout-words";

const until = (iso: string) => ({ on: { layoutId: null, changed: true, reason: "choice", by: "Ana", until: iso } }) as unknown as Layouts;

describe("whyText for a day that is not today", () => {
  beforeEach(() => setVenueTimezone("UTC"));
  afterEach(() => setVenueTimezone(undefined));
  const at = { date: "2030-05-04", time: "20:00" };

  it("gives the time when the layout ends in the day shown, or in the night after it", () => {
    expect(whyText(until("2030-05-04T23:30:00Z"), at)).toBe("Until 23:30 · set by Ana");
    expect(whyText(until("2030-05-05T00:00:00Z"), at)).toBe("Until midnight · set by Ana");
    expect(whyText(until("2030-05-05T02:00:00Z"), at)).toBe("Until 02:00 · set by Ana");
  });

  it("gives the last day when it goes on after that", () => {
    expect(whyText(until("2030-05-07T00:00:00Z"), at)).toBe("Until Mon, May 6, 2030 · set by Ana");
  });
});
