import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FilterChips } from "./filter-chips";

describe("FilterChips", () => {
  it("is a named group of buttons, the one that is on pressed, each with its count", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <FilterChips
        label="Show reservations"
        value="all"
        onChange={onChange}
        options={[
          { value: "all", label: "All", count: 17 },
          { value: "seated", label: "Seated", count: 3 },
          { value: "needsTable", label: "No table", count: 1, tone: "danger" },
        ]}
      />,
    );
    const group = within(screen.getByRole("group", { name: "Show reservations" }));
    expect(group.getByRole("button", { name: "All 17" })).toHaveAttribute("aria-pressed", "true");
    expect(group.getByRole("button", { name: "Seated 3" })).toHaveAttribute("aria-pressed", "false");
    await user.click(group.getByRole("button", { name: "No table 1" }));
    expect(onChange).toHaveBeenCalledWith("needsTable");
    // A tap on the one that is on is reported too: the caller decides what it means.
    await user.click(group.getByRole("button", { name: "All 17" }));
    expect(onChange).toHaveBeenLastCalledWith("all");
  });
});
