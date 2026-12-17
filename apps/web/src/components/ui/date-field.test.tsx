import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { todayIso } from "@/lib/date";
import { DateField } from "./date-field";
import { dayWord } from "./date-words";

const WORDS = { today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday" };

describe("dayWord", () => {
  it("names today and has no word for a far date", () => {
    expect(dayWord(todayIso(), WORDS)).toBe("Today");
    expect(dayWord("2020-01-01", WORDS)).toBeNull();
  });
});

describe("DateField", () => {
  it("carries the day's word alone for a narrow control, so large text shows 'Today' whole instead of a cut date", () => {
    const { container } = render(<DateField value={todayIso()} onChange={() => {}} label="Date" />);
    expect(container.querySelector("[data-date-short]")?.textContent).toBe("Today");
  });

  it("has no short form for a date without such a word", () => {
    const { container } = render(<DateField value="2020-01-01" onChange={() => {}} label="Date" />);
    expect(container.querySelector("[data-date-short]")).toBeNull();
  });
});
