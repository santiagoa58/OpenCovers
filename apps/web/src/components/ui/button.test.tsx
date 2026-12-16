import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button pending", () => {
  it("is an ordinary button until it is pending", () => {
    render(<Button>Add</Button>);
    const button = screen.getByRole("button", { name: "Add" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button.querySelector("[data-idle]")).toBeNull();
    expect(button.querySelector("svg")).toBeNull();
  });

  it("keeps what the button said in place, unseen, with a spinner over it", () => {
    render(
      <Button pending pendingLabel="Adding…">
        Add
      </Button>,
    );
    const button = screen.getByRole("button");
    const idle = button.querySelector("[data-idle]");
    expect(idle).toHaveTextContent("Add");
    expect(idle).toHaveClass("invisible", "contents");
    expect(idle).toHaveAttribute("aria-hidden", "true");
    expect(button).toHaveClass("relative", "disabled:opacity-100");
    const spinner = button.querySelector("svg");
    expect(spinner).toHaveClass("animate-spin");
    expect(spinner?.parentElement).toHaveClass("absolute", "inset-0", "animate-fade");
    expect(spinner?.parentElement).toHaveAttribute("aria-hidden", "true");
  });

  it("says it is busy, takes no taps and tells a screen reader what it is doing", async () => {
    const onClick = vi.fn();
    render(
      <Button pending pendingLabel="Adding…" onClick={onClick}>
        Add
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Adding…" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toBeDisabled();
    expect(screen.getByText("Adding…")).toHaveClass("sr-only");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps its own name when there is no pending label", () => {
    render(<Button pending>Add</Button>);
    const button = screen.getByRole("button", { name: "Add" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector("[data-idle]")).not.toHaveAttribute("aria-hidden");
  });

  it("stays disabled for its own reason once the work is done", () => {
    const { rerender } = render(
      <Button pending disabled>
        Add
      </Button>,
    );
    expect(screen.getByRole("button")).toBeDisabled();
    rerender(<Button disabled>Add</Button>);
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-busy");
  });

  it("does not wrap the child of a button that is a link", () => {
    render(
      <Button asChild pending>
        <a href="/x">Open</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Open" });
    expect(link).toHaveAttribute("aria-busy", "true");
    expect(link.querySelector("svg")).toBeNull();
  });
});
