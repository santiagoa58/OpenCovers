import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PartySizeField } from "./party-size-field";

function Harness({ initial, onValue }: { initial: number; onValue: (value: number) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <PartySizeField
      label="Party size"
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

describe("PartySizeField", () => {
  it("sets a party of up to eight in one tap", async () => {
    const onValue = vi.fn();
    render(<Harness initial={2} onValue={onValue} />);
    expect(screen.getByRole("radiogroup", { name: "Party size" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "2 guests" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "6 guests" }));
    expect(onValue).toHaveBeenLastCalledWith(6);
    expect(screen.getByRole("radio", { name: "6 guests" })).toBeChecked();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });

  it("opens a stepper for a larger party and goes back to one tap", async () => {
    const onValue = vi.fn();
    render(<Harness initial={2} onValue={onValue} />);
    await userEvent.click(screen.getByRole("radio", { name: "9 guests or more" }));
    expect(onValue).toHaveBeenLastCalledWith(9);
    await userEvent.click(screen.getByRole("button", { name: "One guest more" }));
    expect(screen.getByRole("spinbutton", { name: "Party size" })).toHaveValue(10);
    await userEvent.click(screen.getByRole("button", { name: "One guest fewer" }));
    await userEvent.click(screen.getByRole("button", { name: "One guest fewer" }));
    // Eight is a one-tap size again, but the stepper the person opened stays until they tap a size.
    expect(screen.getByRole("spinbutton", { name: "Party size" })).toHaveValue(8);
    await userEvent.click(screen.getByRole("radio", { name: "4 guests" }));
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });

  it("shows the stepper for a party that is already larger than eight, and reports an empty field as no number", async () => {
    const onValue = vi.fn();
    render(<Harness initial={12} onValue={onValue} />);
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    expect(field).toHaveValue(12);
    expect(screen.getByRole("radio", { name: "9 guests or more" })).toBeChecked();
    await userEvent.clear(field);
    expect(onValue).toHaveBeenLastCalledWith(Number.NaN);
  });
});
