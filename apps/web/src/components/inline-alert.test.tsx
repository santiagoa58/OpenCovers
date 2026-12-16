import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InlineAlert } from "./inline-alert";

describe("InlineAlert", () => {
  it("reads an error out at once, and shows it with an icon, not by its colour alone", () => {
    render(<InlineAlert>One of those tables is already taken at that time. Pick another table.</InlineAlert>);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("One of those tables is already taken at that time. Pick another table.");
    expect(alert).toHaveAttribute("data-tone", "error");
    expect(alert.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("reads a warning out at once too, and a note in its turn", () => {
    const { rerender } = render(<InlineAlert tone="warning">The kitchen closes at 22:00.</InlineAlert>);
    expect(screen.getByRole("alert")).toHaveAttribute("data-tone", "warning");
    rerender(<InlineAlert tone="info">A table is chosen for you.</InlineAlert>);
    expect(screen.getByRole("status")).toHaveTextContent("A table is chosen for you.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("carries a heading and what to do about it", () => {
    render(
      <InlineAlert title="Could not load the history" action={<button type="button">Try again</button>}>
        Check your connection.
      </InlineAlert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Could not load the history");
    expect(alert).toHaveTextContent("Check your connection.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("comes into view when it answers a press on Save, and only then", () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const { unmount } = render(<InlineAlert>Always there</InlineAlert>);
      expect(scrollIntoView).not.toHaveBeenCalled();
      unmount();
      render(<InlineAlert reveal>Could not save</InlineAlert>);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
