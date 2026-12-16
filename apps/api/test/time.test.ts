import { describe, expect, it } from "vitest";
import { formatTime, localDateTime, toTimestamp } from "../src/lib/time";

describe("a local time as a moment", () => {
  const ZONES = ["America/New_York", "Europe/Madrid", "Australia/Lord_Howe", "Asia/Kolkata", "UTC"];
  // The days on which clocks change in one of them, and an ordinary one.
  const DATES = ["2027-03-14", "2027-11-07", "2027-03-28", "2027-10-31", "2027-04-04", "2027-10-03", "2027-06-01"];

  it("is that time on that date again, unless the clocks skip it", () => {
    for (const zone of ZONES) {
      for (const date of DATES) {
        const missed: string[] = [];
        for (let minute = 0; minute < 24 * 60; minute += 15) {
          const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
          const back = localDateTime(toTimestamp(date, time, zone), zone);
          if (back.date !== date || back.time !== time) missed.push(time);
        }
        // One hour at most is skipped, and half of one on Lord Howe Island.
        expect(missed.length, `${zone} ${date} ${missed.join(" ")}`).toBeLessThanOrEqual(4);
        expect(missed.every((time) => time < "04:00")).toBe(true);
      }
    }
  });

  it("puts a time that the clocks skip after the change", () => {
    expect(formatTime(toTimestamp("2027-03-14", "02:30", "America/New_York"), "America/New_York")).toBe("03:30");
    expect(formatTime(toTimestamp("2027-03-28", "02:30", "Europe/Madrid"), "Europe/Madrid")).toBe("03:30");
  });
});
