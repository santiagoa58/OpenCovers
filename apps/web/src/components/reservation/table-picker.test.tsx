import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Table } from "@/lib/api";
import { bestFit, TablePicker } from "./table-picker";

const table = (id: string, seats: number, zone = "main"): Table => ({ id, name: id.toUpperCase(), seats, zone, shape: "round", posX: 0, posY: 0, rotation: 0 });
const TABLES = [table("t1", 2), table("t2", 4), table("t3", 6), table("p1", 4, "patio"), table("p2", 4, "patio")];

describe("bestFit", () => {
  it("picks the smallest free table that seats the whole party", () => {
    expect(bestFit(TABLES, 2)).toEqual(["t1"]);
    expect(bestFit(TABLES, 3)).toEqual(["p1"]);
    expect(bestFit(TABLES, 5)).toEqual(["t3"]);
  });

  it("skips a table another party holds", () => {
    expect(bestFit(TABLES, 2, new Set(["t1"]))).toEqual(["p1"]);
  });

  it("combines the fewest tables of one zone when no single table is enough", () => {
    // Eight guests: two patio tables seat exactly eight; T3 + T2 would seat ten.
    expect(bestFit(TABLES, 8)).toEqual(["p1", "p2"]);
    expect(bestFit(TABLES, 10)).toEqual(["t3", "t2"]);
  });

  it("crosses zones only when no zone alone is enough, and gives up when nothing is", () => {
    expect(bestFit(TABLES, 14).sort()).toEqual(["p1", "p2", "t3"].sort());
    expect(bestFit(TABLES, 40)).toEqual([]);
    expect(bestFit(TABLES, 0)).toEqual([]);
  });
});

describe("TablePicker", () => {
  function setup(props: Partial<Parameters<typeof TablePicker>[0]> = {}) {
    const onChange = vi.fn();
    render(<TablePicker tables={TABLES} selected={[]} onChange={onChange} partySize={4} {...props} />);
    return { onChange, user: userEvent.setup() };
  }

  it("groups the tables by zone and says name, seats and state for each", () => {
    setup({ availability: [{ id: "t2", available: false, reservedUntil: "21:15" }, { id: "t1", available: true }] });
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByText("patio")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "T1, 2 seats, Free" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "T2, 4 seats, Taken until 21:15" })).toBeEnabled();
    // The seat count is an icon and a number, read out as seats, apart from the name.
    expect(screen.getByRole("button", { name: /^T1,/ }).querySelector("[data-slot=seats]")).toHaveTextContent("22 seats");
  });

  it("does not count the reservation's own tables as taken", () => {
    setup({ selected: ["t2"], ownTables: ["t2"], availability: [{ id: "t2", available: false, reservedUntil: "21:15" }] });
    expect(screen.getByRole("button", { name: "T2, 4 seats, Selected" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("table-picker-summary")).not.toBeInTheDocument();
  });

  it("says what joined tables seat together, in a quiet line", () => {
    setup({ selected: ["t2", "t3"] });
    const summary = screen.getByTestId("table-picker-summary");
    expect(summary).toHaveTextContent(/^T2 \+ T3 · \d+ seats together$/);
    expect(summary).not.toHaveAttribute("role");
  });

  it("locks a taken table for a new booking, and nothing can be chosen while the state is being checked", () => {
    setup({ lockTaken: true, availability: [{ id: "t2", available: false, reservedUntil: "21:15" }] });
    expect(screen.getByRole("button", { name: /^T2,/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^T1,/ })).toBeEnabled();
  });

  it("waits for the check before it calls a table free", () => {
    setup({ checking: true });
    expect(screen.getByRole("button", { name: "T1, 2 seats, Checking…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /^Best fit/ })).not.toBeInTheDocument();
  });

  it("toggles a table and takes the best fit in one tap", async () => {
    const { onChange, user } = setup({ selected: ["t1"] });
    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("T1 · 2 seats: not enough for 4 guests");
    await user.click(screen.getByRole("button", { name: /^T3,/ }));
    expect(onChange).toHaveBeenLastCalledWith(["t1", "t3"]);
    await user.click(screen.getByRole("button", { name: /^T1,/ }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await user.click(screen.getByRole("button", { name: "Best fit: P1" }));
    expect(onChange).toHaveBeenLastCalledWith(["p1"]);
  });
});
