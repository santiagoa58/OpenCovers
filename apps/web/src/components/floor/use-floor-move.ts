import { useState } from "react";
import type { useReservationActions } from "@/hooks/use-reservation-actions";
import type { FloorTable } from "@/lib/api";
import { tablesWith } from "@/lib/layouts";

/** The party being moved to another table by tapping the plan. */
export interface Moving {
  reservationId: string;
  guestName?: string;
  partySize?: number;
  from: string[];
  /** The table the move started from, for the list of targets. */
  source: FloorTable | null;
}

export interface MoveStart {
  reservationId: string;
  guestName?: string;
  partySize?: number;
  tables: string[];
  source: FloorTable | null;
}

/** Moving a party to another table: by tapping a free table on the plan, or from the list of targets. */
export function useFloorMove({
  tables,
  actions,
  onStart,
}: {
  tables: FloorTable[];
  actions: ReturnType<typeof useReservationActions>;
  /** The move is about to start: whatever hides the plan steps aside. */
  onStart: () => void;
}) {
  const [moving, setMoving] = useState<Moving | null>(null);
  const [moveList, setMoveList] = useState(false);

  function startMove(from: MoveStart) {
    onStart();
    // On a phone the plan can be off screen when the move starts from the list or the panel.
    document.querySelector("[data-testid='floor-room']")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    setMoving({ reservationId: from.reservationId, guestName: from.guestName, partySize: from.partySize, from: from.tables, source: from.source });
  }

  async function moveTo(reservationId: string, targetTableId: string, from: string[]) {
    setMoveList(false);
    setMoving(null);
    const target = tables.find((table) => table.id === targetTableId);
    await actions.setTables({ id: reservationId, status: "booked", tables: from }, target ? tablesWith(target) : [targetTableId]);
  }

  return { moving, setMoving, moveList, setMoveList, startMove, moveTo };
}

export type FloorMove = ReturnType<typeof useFloorMove>;
