import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Layouts } from "./api";
import { setVenueTimezone } from "./date";
import { NO_CHANGES } from "./layouts";
import { changesText, plannedText, whyText } from "./layout-words";

const until = (iso: string, lastDate = iso.slice(0, 10)) => ({ on: { layoutId: null, changed: true, reason: "choice", by: "Ana", until: iso, lastDate } }) as unknown as Layouts;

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
    expect(whyText(until("2030-05-07T00:00:00Z", "2030-05-06"), at)).toBe("Until Mon, May 6, 2030 · set by Ana");
    // A restaurant that closes at one in the morning.
    expect(whyText(until("2030-05-07T01:00:00Z", "2030-05-06"), at)).toBe("Until Mon, May 6, 2030 · set by Ana");
  });
});

describe("plannedText", () => {
  beforeEach(() => setVenueTimezone("UTC"));
  afterEach(() => setVenueTimezone(undefined));
  const choice = { id: "c", layoutId: null, changes: null, by: "Ana", date: "2030-05-04", startsAt: "2030-05-04T01:00:00Z", endsAt: "2030-05-05T01:00:00Z" };

  it("gives hours only when it is not the whole day", () => {
    expect(plannedText({ ...choice, allDay: true })).toBe("Sat, May 4, 2030");
    expect(plannedText({ ...choice, allDay: false, startsAt: "2030-05-04T18:00:00Z" })).toBe("Sat, May 4, 2030 · 18:00 to 01:00");
  });
});

describe("changesText", () => {
  it("does not count the place of an extra table as a move", () => {
    const place = (id: string) => ({ id, x: 10, y: 10, rotation: 0 });
    const changes = { ...NO_CHANGES, closed: ["t1"], extra: ["e1", "e2"], moved: [place("e1"), place("t2")] };
    expect(changesText(changes, [])).toBe("1 table closed · 2 extra tables · 1 table moved");
    expect(changesText({ ...changes, moved: [place("e1"), place("e2")] }, [])).toBe("1 table closed · 2 extra tables");
  });
});
