import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Table } from "@/lib/api";
import { bestFit, tapTable, trimTables } from "@/lib/table-choices";
import { TablePicker } from "./table-picker";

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

describe("tapTable", () => {
  it("switches to the tapped table when the chosen one already seats the party", () => {
    expect(tapTable(TABLES, [], "t1", 2)).toEqual(["t1"]);
    expect(tapTable(TABLES, ["t1"], "t2", 2)).toEqual(["t2"]);
    // However many taps, a party of two holds one table.
    const taps = ["t1", "t2", "t3", "p1", "p2"].reduce((chosen, id) => tapTable(TABLES, chosen, id, 2), [] as string[]);
    expect(taps).toEqual(["p2"]);
  });

  it("joins tables only while the chosen ones are too small", () => {
    // Eight guests: 4 seats, then 4 + 4, and from there a tap switches instead of adding.
    expect(tapTable(TABLES, ["p1"], "p2", 8)).toEqual(["p1", "p2"]);
    expect(tapTable(TABLES, ["p1", "p2"], "t3", 8)).toEqual(["p1", "t3"]);
  });

  it("swaps the last joined table, and adds again when the swap leaves the party short", () => {
    // Twelve guests on T3 (6) + T2 (4) + T1 (2). Swapping T1 for P1 (4) still seats them.
    expect(tapTable(TABLES, ["t3", "t2", "t1"], "p1", 12)).toEqual(["t3", "t2", "p1"]);
    // Ten guests on T3 (6) + T2 (4). Swapping T2 for T1 (2) seats only eight, so the next tap joins a table again.
    const swapped = tapTable(TABLES, ["t3", "t2"], "t1", 10);
    expect(swapped).toEqual(["t3", "t1"]);
    expect(tapTable(TABLES, swapped, "p1", 12)).toEqual(["t3", "t1", "p1"]);
  });

  it("lets go of an earlier table that a bigger one makes unnecessary", () => {
    // Six guests: T1 (2) is too small, and T3 (6) seats them alone.
    expect(tapTable(TABLES, ["t1"], "t3", 6)).toEqual(["t3"]);
    // Eight guests on T1 (2) + T2 (4), then T3 (6): T2 + T3 seat them, T1 is no longer needed.
    expect(tapTable(TABLES, ["t1", "t2"], "t3", 8)).toEqual(["t2", "t3"]);
  });

  it("drops a chosen table that is tapped again", () => {
    expect(tapTable(TABLES, ["t3", "t2"], "t3", 10)).toEqual(["t2"]);
    expect(tapTable(TABLES, ["t1"], "t1", 2)).toEqual([]);
  });

  it("takes one table at a time while the party size is not known", () => {
    expect(tapTable(TABLES, ["t1"], "t2", 0)).toEqual(["t2"]);
  });
});

describe("trimTables", () => {
  it("keeps the first tables chosen and drops the ones the party can do without", () => {
    expect(trimTables(TABLES, ["t1", "t2", "t3", "p1", "p2"], 2)).toEqual(["t1"]);
    expect(trimTables(TABLES, ["t3", "t2", "p1"], 8)).toEqual(["t3", "t2"]);
    // T1 alone is too small for six; T3 alone is enough, so T1 goes although it was chosen first.
    expect(trimTables(TABLES, ["t1", "t3"], 6)).toEqual(["t3"]);
  });

  it("leaves a choice that is exact, too small or for a party of unknown size as it is", () => {
    expect(trimTables(TABLES, ["p1", "p2"], 8)).toEqual(["p1", "p2"]);
    expect(trimTables(TABLES, ["t1"], 6)).toEqual(["t1"]);
    expect(trimTables(TABLES, ["t1", "t2"], Number.NaN)).toEqual(["t1", "t2"]);
    expect(trimTables(TABLES, [], 2)).toEqual([]);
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
    setup({ selected: ["t2", "t3"], partySize: 10 });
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

  it("joins a table while the party does not fit, drops a chosen one and takes the best fit in one tap", async () => {
    const { onChange, user } = setup({ selected: ["t1"] });
    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("T1 · 2 seats, not enough for 4 guests");
    await user.click(screen.getByRole("button", { name: /^P1,/ }));
    // T1 was too small and P1 seats the four alone, so it takes T1's place.
    expect(onChange).toHaveBeenLastCalledWith(["p1"]);
    await user.click(screen.getByRole("button", { name: /^T1,/ }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await user.click(screen.getByRole("button", { name: "Best fit: P1" }));
    expect(onChange).toHaveBeenLastCalledWith(["p1"]);
  });

  it("switches tables instead of adding one once the party is seated", async () => {
    const { onChange, user } = setup({ selected: ["t2"], partySize: 2 });
    await user.click(screen.getByRole("button", { name: /^T3,/ }));
    expect(onChange).toHaveBeenLastCalledWith(["t3"]);
  });

  it("joins a second table for a party no single choice seats yet", async () => {
    const { onChange, user } = setup({ selected: ["t2"], partySize: 8 });
    await user.click(screen.getByRole("button", { name: /^P1,/ }));
    expect(onChange).toHaveBeenLastCalledWith(["t2", "p1"]);
  });

  it("swaps the last of the joined tables for the tapped one", async () => {
    const { onChange, user } = setup({ selected: ["t2", "p1"], partySize: 8 });
    await user.click(screen.getByRole("button", { name: /^P2,/ }));
    expect(onChange).toHaveBeenLastCalledWith(["t2", "p2"]);
  });

  it("says when a party holds more tables than it needs and keeps only those in one tap", async () => {
    // A reservation made elsewhere: two guests at five tables.
    const { onChange, user } = setup({ selected: ["t1", "t2", "t3", "p1", "p2"], partySize: 2 });
    const summary = screen.getByTestId("table-picker-summary");
    expect(summary).toHaveTextContent("More tables than needed for 2 guests");
    expect(summary).toHaveAttribute("role", "status");
    await user.click(screen.getByRole("button", { name: "Keep T1 only" }));
    expect(onChange).toHaveBeenLastCalledWith(["t1"]);
  });

  it("offers no trim while the tables are being saved", () => {
    setup({ selected: ["t1", "t2"], partySize: 2, disabled: true });
    expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("More tables than needed for 2 guests");
    expect(screen.queryByRole("button", { name: /^Keep / })).not.toBeInTheDocument();
  });

  describe("with a floor layout on at that time", () => {
    const joined = { tables: ["t1", "t2"], seats: 8 };
    const availability: Parameters<typeof TablePicker>[0]["availability"] = [
      { id: "t1", available: true, joined },
      { id: "t2", available: true, joined },
      { id: "t3", available: false, unavailable: { reason: "closed", until: "23:30" } },
      { id: "p1", available: true },
      { id: "p2", available: true },
    ];

    it("shows joined tables as one choice with the seats they have together, taken and dropped together", async () => {
      const { onChange, user } = setup({ availability, partySize: 7 });
      expect(screen.queryByRole("button", { name: /^T2,/ })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "T1 + T2, 8 seats, Free" }));
      expect(onChange).toHaveBeenLastCalledWith(["t1", "t2"]);
      // One join seats them, although its seats are more than its tables have apart.
      expect(screen.getByRole("button", { name: "Best fit: T1 + T2" })).toBeInTheDocument();
    });

    it("is not free to a party that holds one part while somebody else holds the other", () => {
      const held = [
        { id: "t1", available: false, reservedUntil: "21:00", joined },
        { id: "t2", available: false, reservedUntil: "22:00", joined },
      ];
      setup({ availability: held, ownTables: ["t1"] });
      expect(screen.getByRole("button", { name: "T1 + T2, 8 seats, Taken until 22:00" })).toBeInTheDocument();
    });

    it("is free to a party that holds one part while nobody holds the other", () => {
      const held = [
        { id: "t1", available: false, reservedUntil: "21:00", joined },
        { id: "t2", available: false, joined },
      ];
      setup({ availability: held, ownTables: ["t1"] });
      expect(screen.getByRole("button", { name: "T1 + T2, 8 seats, Free" })).toBeInTheDocument();
    });

    it("drops a chosen join in one tap and does not call it more tables than needed", async () => {
      const { onChange, user } = setup({ availability, selected: ["t1", "t2"], partySize: 2 });
      expect(screen.queryByTestId("table-picker-summary")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "T1 + T2, 8 seats, Selected" }));
      expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it("never lets a closed table be picked, and says until when", () => {
      setup({ availability });
      expect(screen.getByRole("button", { name: "T3, 6 seats, Closed until 23:30" })).toBeDisabled();
    });

    it("says why a chosen closed table cannot stay, and only drops it", async () => {
      const { onChange, user } = setup({ availability, selected: ["t3"], partySize: 2 });
      expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("T3 is closed until 23:30.");
      await user.click(screen.getByRole("button", { name: /^T3,/ }));
      expect(onChange).toHaveBeenLastCalledWith([]);
      // A free table takes the place of the closed one.
      await user.click(screen.getByRole("button", { name: /^P1,/ }));
      expect(onChange).toHaveBeenLastCalledWith(["p1"]);
    });

    it("says so when the party has only a part of a join", () => {
      setup({ availability, selected: ["t1"], ownTables: ["t1"], partySize: 2 });
      expect(screen.getByTestId("table-picker-summary")).toHaveTextContent("T1 is joined with T2 at that time.");
    });

    it("leaves a party that already sits at its closed table", () => {
      setup({ availability, selected: ["t3"], keeps: ["t3"], ownTables: ["t3"], partySize: 2 });
      expect(screen.queryByTestId("table-picker-summary")).not.toBeInTheDocument();
    });

    it("offers an extra table only while it is in the room", () => {
      const tables = [...TABLES, { ...table("x1", 6), layoutOnly: true as const }];
      const { rerender } = render(<TablePicker tables={tables} selected={[]} onChange={() => {}} partySize={2} availability={availability} />);
      expect(screen.queryByRole("button", { name: /^X1,/ })).not.toBeInTheDocument();
      rerender(<TablePicker tables={tables} selected={[]} onChange={() => {}} partySize={2} availability={[...availability, { id: "x1", available: true }]} />);
      expect(screen.getByRole("button", { name: "X1, 6 seats, Free" })).toBeEnabled();
    });
  });
});
