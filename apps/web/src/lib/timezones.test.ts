import { describe, expect, it } from "vitest";
import { TIMEZONES, timeZoneChoices } from "./timezones";

describe("timeZoneChoices", () => {
  it("lists the device's zone once when the device calls a listed zone by its older name", () => {
    const { options, detected } = timeZoneChoices("Asia/Calcutta");
    expect(detected).toBe("Asia/Kolkata");
    expect(options).toEqual([...TIMEZONES]);
  });

  it("picks a listed zone as it is", () => {
    expect(timeZoneChoices("Europe/Madrid")).toEqual({ options: [...TIMEZONES], detected: "Europe/Madrid" });
  });

  it("adds a zone the list lacks at its end, once", () => {
    const { options, detected } = timeZoneChoices("Asia/Kathmandu");
    expect(detected).toBe("Asia/Kathmandu");
    expect(options.filter((zone) => zone === "Asia/Kathmandu")).toHaveLength(1);
    expect(options.at(-1)).toBe("Asia/Kathmandu");
  });
});
