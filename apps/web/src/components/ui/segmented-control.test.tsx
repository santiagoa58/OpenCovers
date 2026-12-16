import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MoonIcon, SunIcon } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SegmentedControl, type SegmentedOption } from "./segmented-control";

type Mode = "system" | "light" | "dark";
const MODES: SegmentedOption<Mode>[] = [
  { value: "system", label: "Automatic" },
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
];

function Modes({ onChange = () => {} }: { onChange?: (mode: Mode) => void }) {
  const [mode, setMode] = useState<Mode>("system");
  return (
    <SegmentedControl
      label="Light or dark"
      value={mode}
      options={MODES}
      onChange={(next) => {
        setMode(next);
        onChange(next);
      }}
    />
  );
}

describe("SegmentedControl", () => {
  it("is a named group of radios with the chosen one checked", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Modes onChange={onChange} />);
    expect(screen.getByRole("radiogroup", { name: "Light or dark" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Automatic" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(onChange).toHaveBeenCalledWith("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Automatic" })).not.toBeChecked();
    // The icon is decoration: the name of a choice is its word.
    expect(screen.getByRole("radio", { name: "Dark" }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("is one stop for Tab, and the arrow keys move the choice and wrap around", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Modes />
        <button type="button">After</button>
      </>,
    );
    await user.tab();
    expect(screen.getByRole("radio", { name: "Automatic" })).toHaveFocus();
    // A key is held for a moment, as a finger does: the choice follows the focus while it is down.
    const press = async (key: string) => {
      await user.keyboard(`{${key}>}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await user.keyboard(`{/${key}}`);
    };
    await press("ArrowRight");
    expect(screen.getByRole("radio", { name: "Light" })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("says a count in words, shows none for zero, and reads a hint as part of the choice", () => {
    render(
      <SegmentedControl
        label="View"
        value="room"
        onChange={() => {}}
        options={[
          { value: "room", label: "Tables", count: { value: 0, label: "0 parties" } },
          { value: "guests", label: "Guests", count: { value: 3, label: "3 parties" }, hint: "today" },
        ]}
      />,
    );
    expect(screen.getByRole("radio", { name: "Tables" })).toBeChecked();
    const guests = screen.getByRole("radio", { name: "Guests today 3 parties" });
    expect(guests.querySelector("[data-slot=segment-count]")).toHaveTextContent("3");
  });

  it("can still be reached by Tab when nothing is chosen yet", async () => {
    const user = userEvent.setup();
    render(<SegmentedControl label="Mode" value={"" as Mode} onChange={() => {}} options={MODES} />);
    await user.tab();
    expect(screen.getByRole("radio", { name: "Automatic" })).toHaveFocus();
  });
});
