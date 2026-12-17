import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Ticker } from "./ticker";

describe("Ticker", () => {
  it("shows the first value still, and a new one rising in", () => {
    const { rerender } = render(<Ticker value={9} />);
    expect(screen.getByText("9")).not.toHaveClass("animate-tick");
    rerender(<Ticker value={8} />);
    expect(screen.getByText("8")).toHaveClass("animate-tick");
    expect(screen.queryByText("9")).not.toBeInTheDocument();
  });

  it("draws what it is given for the value", () => {
    const { rerender } = render(<Ticker value="3:12">3 reservations · 12 guests</Ticker>);
    rerender(<Ticker value="4:14">4 reservations · 14 guests</Ticker>);
    expect(screen.getByText("4 reservations · 14 guests")).toHaveClass("animate-tick");
  });

  it("animates a change back to the first value too", () => {
    const { rerender } = render(<Ticker value={2} />);
    rerender(<Ticker value={3} />);
    rerender(<Ticker value={2} />);
    expect(screen.getByText("2")).toHaveClass("animate-tick");
  });
});
