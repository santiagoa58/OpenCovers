import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PartySize, Seats } from "./form-parts";

describe("Seats and PartySize", () => {
  it("shows a table's seats as an icon and a number, and says them in words", () => {
    render(<Seats count={4} />);
    const seats = document.querySelector("[data-slot=seats]");
    expect(seats).toHaveTextContent("4");
    expect(seats?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    // The bare number is for the eye only: a screen reader hears "4 seats", once.
    expect(screen.getByText("4 seats")).toHaveClass("sr-only");
    expect(screen.getByText("4")).toHaveAttribute("aria-hidden", "true");
  });

  it("shows a party's size the same way, read out as a party", () => {
    render(<PartySize count={1} className="text-xs" />);
    const party = document.querySelector("[data-slot=party-size]");
    expect(party).toHaveClass("text-xs");
    expect(party?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Party of 1")).toHaveClass("sr-only");
    expect(screen.getByText("1")).toHaveAttribute("aria-hidden", "true");
  });
});
