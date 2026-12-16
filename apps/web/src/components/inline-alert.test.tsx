import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

  it("carries a heading and the ways out, one button or several", () => {
    render(
      <InlineAlert
        title="That table is taken"
        action={
          <>
            <button type="button">Pick another table</button>
            <button type="button">Choose for me</button>
          </>
        }
      >
        Another party holds it during this visit.
      </InlineAlert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-slot", "inline-alert");
    expect(alert).toHaveTextContent("That table is taken");
    expect(alert).toHaveTextContent("Another party holds it during this visit.");
    expect(screen.getByRole("button", { name: "Pick another table" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose for me" })).toBeInTheDocument();
  });

  it("is not read out over the person when it is part of the page from the start", () => {
    render(<InlineAlert quiet>Two parties hold the same table.</InlineAlert>);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Two parties hold the same table.")).toBeInTheDocument();
  });

  describe("coming into view", () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    beforeEach(() => {
      scrollIntoView.mockClear();
      Element.prototype.scrollIntoView = scrollIntoView;
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });

    it("happens when it answers a press on Save, and only then", () => {
      const { unmount } = render(<InlineAlert>Always there</InlineAlert>);
      expect(scrollIntoView).not.toHaveBeenCalled();
      unmount();
      render(<InlineAlert reveal>Could not save</InlineAlert>);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" });
    });

    it("happens again for each new failure, and not for a redraw of the same one", () => {
      const first = { title: "That table is taken" };
      const { rerender } = render(<InlineAlert reveal={first}>Taken</InlineAlert>);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      rerender(<InlineAlert reveal={first}>Taken</InlineAlert>);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      rerender(<InlineAlert reveal={{ title: "That table is taken" }}>Taken</InlineAlert>);
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });
  });
});
