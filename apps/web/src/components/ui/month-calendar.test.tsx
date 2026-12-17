import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MonthCalendar } from "./month-calendar";

describe("MonthCalendar", () => {
  it("names the days that have reservations, and marks only those", () => {
    render(<MonthCalendar value="2026-12-17" marked={new Set(["2026-12-19"])} onSelect={() => {}} onMonth={() => {}} />);
    expect(screen.getByRole("button", { name: "Saturday, December 19, 2026, has reservations" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Friday, December 18, 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thursday, December 17, 2026" })).toHaveAttribute("aria-pressed", "true");
  });

  it("starts the week on Monday: December 2026 begins on a Tuesday", () => {
    const { container } = render(<MonthCalendar value="2026-12-17" marked={new Set()} onSelect={() => {}} onMonth={() => {}} />);
    const days = container.querySelectorAll(".grid-cols-7")[1]?.children;
    expect(days?.[0]?.tagName).toBe("SPAN");
    expect(days?.[1]?.tagName).toBe("BUTTON");
    expect(days?.[1]).toHaveAccessibleName("Tuesday, December 1, 2026");
  });

  it("says which month is on show, from the first one and as the person moves", async () => {
    const onMonth = vi.fn();
    render(<MonthCalendar value="2026-12-17" marked={new Set()} onSelect={() => {}} onMonth={onMonth} />);
    expect(onMonth).toHaveBeenLastCalledWith("2026-12");
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onMonth).toHaveBeenLastCalledWith("2027-01");
    expect(screen.getByText("January 2027")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onMonth).toHaveBeenLastCalledWith("2026-11");
  });

  it("picks the day that is tapped", async () => {
    const onSelect = vi.fn();
    render(<MonthCalendar value="2026-12-17" marked={new Set()} onSelect={onSelect} onMonth={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Monday, December 21, 2026" }));
    expect(onSelect).toHaveBeenCalledWith("2026-12-21");
  });
});
