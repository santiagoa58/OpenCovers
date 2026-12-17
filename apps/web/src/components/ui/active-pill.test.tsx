import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { MotionProvider } from "./motion-provider";
import { SegmentedControl } from "./segmented-control";

const OPTIONS = [
  { value: "tables", label: "Tables" },
  { value: "guests", label: "Guests" },
];

function Choice({ label }: { label: string }) {
  const [value, setValue] = useState("tables");
  return <SegmentedControl label={label} value={value} onChange={setValue} options={OPTIONS} />;
}

const pillOf = (group: HTMLElement) => group.querySelectorAll('[data-slot="active-pill"]');

describe("ActivePill", () => {
  it("marks the chosen item only, and follows the choice", async () => {
    render(
      <MotionProvider>
        <Choice label="View" />
      </MotionProvider>,
    );
    const group = screen.getByRole("radiogroup", { name: "View" });
    expect(pillOf(group)).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Tables" })).toContainElement(pillOf(group)[0] as HTMLElement);

    await userEvent.click(screen.getByRole("radio", { name: "Guests" }));
    expect(pillOf(group)).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Guests" })).toContainElement(pillOf(group)[0] as HTMLElement);
  });

  it("is not read out and does not take a tap", () => {
    render(<Choice label="View" />);
    const pill = pillOf(screen.getByRole("radiogroup"))[0];
    expect(pill).toHaveAttribute("aria-hidden", "true");
    expect(pill).toHaveClass("pointer-events-none");
    expect(screen.getByRole("radio", { name: "Tables" })).toHaveAccessibleName("Tables");
  });

  it("keeps two rows on one screen apart", async () => {
    render(
      <MotionProvider>
        <Choice label="First" />
        <Choice label="Second" />
      </MotionProvider>,
    );
    await userEvent.click(screen.getAllByRole("radio", { name: "Guests" })[0]);
    expect(pillOf(screen.getByRole("radiogroup", { name: "First" }))).toHaveLength(1);
    expect(pillOf(screen.getByRole("radiogroup", { name: "Second" }))).toHaveLength(1);
    expect(screen.getAllByRole("radio", { name: "Tables" })[1]).toBeChecked();
  });
});
