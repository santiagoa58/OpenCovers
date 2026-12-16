import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CalendarPlusIcon } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { ChoiceButton } from "./choice-button";

describe("ChoiceButton", () => {
  it("is one button named by its title and hint, with its icon and arrow as decoration", async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(<ChoiceButton look="card" icon={CalendarPlusIcon} title="New reservation" hint="Book a table for any day and time." chevron onClick={onClick} />);
    // The title and the hint are two lines of one name.
    const button = screen.getByRole("button", { name: /^New reservation\s*Book a table for any day and time\.$/ });
    expect(button).toHaveAttribute("type", "button");
    for (const svg of button.querySelectorAll("svg")) expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(button.querySelectorAll("svg")).toHaveLength(2);
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("holds a row of its own and cannot be pressed while disabled", async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <ChoiceButton aria-label="Seat Ana Souza at T1" disabled onClick={onClick}>
        <span>20:30</span>
        <span>Ana Souza</span>
      </ChoiceButton>,
    );
    const button = screen.getByRole("button", { name: "Seat Ana Souza at T1" });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("20:30Ana Souza");
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
