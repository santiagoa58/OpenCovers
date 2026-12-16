import { describe, expect, it } from "vitest";
import { compactNames, numberedNames } from "./table-names";

describe("numberedNames", () => {
  it("counts up from the number typed, and starts at 1 when there is none", () => {
    expect(numberedNames("A1", 5)).toEqual(["A1", "A2", "A3", "A4", "A5"]);
    expect(numberedNames("Table 9", 3)).toEqual(["Table 9", "Table 10", "Table 11"]);
    expect(numberedNames("Window", 2)).toEqual(["Window 1", "Window 2"]);
    expect(numberedNames("A08", 3)).toEqual(["A08", "A09", "A10"]);
  });

  it("leaves one table as it was typed", () => {
    expect(numberedNames("Bar", 1)).toEqual(["Bar"]);
    expect(numberedNames("Bar", Number.NaN)).toEqual(["Bar"]);
  });
});

describe("compactNames", () => {
  it("says a run of three or more names by its two ends", () => {
    expect(compactNames(["A1", "A2", "A3", "A4"])).toBe("A1–A4");
    expect(compactNames(["A1", "A2"])).toBe("A1, A2");
    expect(compactNames(["A1", "A2", "A3", "B1", "Bar", "P1", "P2", "P3"])).toBe("A1–A3, B1, Bar, P1–P3");
  });
});
