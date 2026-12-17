import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { FloorTable } from "@/lib/api";
import { FreeTableDialog } from "./free-table-dialog";
import { MoveDialog } from "./move-dialog";

const table = (id: string, more: Partial<FloorTable> = {}): FloorTable => ({
  id, name: id, seats: 2, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0, occupied: false, ...more,
});
const joined = { tables: ["T2", "T3"], seats: 6 };
const SOURCE = table("T1", { occupied: true, reservationId: "r1", partySize: 2, guestName: "Lee" });

describe("MoveDialog", () => {
  const open = (tables: FloorTable[], source = SOURCE) => {
    const onMove = vi.fn();
    render(<MoveDialog source={source} tables={tables} pending={false} onMove={onMove} onClose={() => {}} />);
    return { onMove, user: userEvent.setup() };
  };

  it("offers joined tables as one target, and no closed one", async () => {
    const { onMove, user } = open([SOURCE, table("T2", { joined }), table("T3", { joined }), table("T4", { closed: true })]);
    expect(screen.queryByRole("button", { name: /T4/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /T3/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /T2 \+ T3/ }));
    expect(onMove).toHaveBeenCalledWith("r1", "T2");
  });

  it("does not offer a join with a party at one of its tables", () => {
    open([SOURCE, table("T2", { joined }), table("T3", { joined, occupied: true }), table("T5")]);
    expect(screen.queryByRole("button", { name: /T2/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /T5/ })).toBeInTheDocument();
  });
});

describe("FreeTableDialog", () => {
  it("names every table of a join, with the seats they have together", () => {
    const tables = [table("T2", { joined }), table("T3", { joined })];
    const props = { arriving: [], tableNames: new Map(tables.map(({ id, name }) => [id, name])), onSeatHere: vi.fn() };
    render(<FreeTableDialog {...(props as unknown as Parameters<typeof FreeTableDialog>[0])} table={tables[0]} tables={tables} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("T2 + T3");
    expect(screen.getByRole("dialog")).toHaveTextContent("6 seats");
  });
});
