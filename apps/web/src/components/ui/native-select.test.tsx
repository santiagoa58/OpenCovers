import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { NativeSelect } from "./native-select";

describe("NativeSelect", () => {
  it("is the browser's own select: it keeps its label, its value and what the caller listens for", () => {
    const onChange = vi.fn();
    render(
      <>
        <label htmlFor="shape">Shape</label>
        <NativeSelect id="shape" defaultValue="round" onChange={onChange}>
          <option value="round">Round</option>
          <option value="square">Square</option>
        </NativeSelect>
      </>,
    );
    const select = screen.getByRole("combobox", { name: "Shape" });
    expect(select.tagName).toBe("SELECT");
    expect(select).toHaveValue("round");
    fireEvent.change(select, { target: { value: "square" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(select).toHaveValue("square");
  });

  it("hands the select itself to a ref, so a form library can register it", () => {
    const ref = createRef<HTMLSelectElement>();
    render(
      <NativeSelect ref={ref} aria-label="Role">
        <option value="read">Read</option>
      </NativeSelect>,
    );
    expect(ref.current).toBe(screen.getByRole("combobox", { name: "Role" }));
  });

  it("draws its own arrow, apart from the value and unseen by a screen reader", () => {
    render(
      <NativeSelect aria-label="Role" className="w-40">
        <option value="read">Read</option>
      </NativeSelect>,
    );
    const select = screen.getByRole("combobox", { name: "Role" });
    const field = select.closest('[data-slot="native-select"]') as HTMLElement;
    // The caller places the field; the select fills it and leaves the arrow its own room on the right.
    expect(field).toHaveClass("w-40");
    expect(select).toHaveClass("appearance-none", "pr-9", "truncate");
    expect(field.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("carries the disabled and the invalid state to the select", () => {
    render(
      <NativeSelect aria-label="Role" disabled aria-invalid="true">
        <option value="read">Read</option>
      </NativeSelect>,
    );
    const select = screen.getByRole("combobox", { name: "Role" });
    expect(select).toBeDisabled();
    expect(select).toHaveAttribute("aria-invalid", "true");
  });

  it("makes room for an icon in front of the value", () => {
    render(
      <NativeSelect aria-label="Time" leading={<svg data-testid="clock" />}>
        <option value="12:00">12:00</option>
      </NativeSelect>,
    );
    expect(screen.getByRole("combobox", { name: "Time" })).toHaveClass("pl-9");
    expect(screen.getByTestId("clock").parentElement).toHaveAttribute("aria-hidden", "true");
  });
});
