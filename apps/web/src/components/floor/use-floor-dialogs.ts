import { useState } from "react";
import type { FloorTable } from "@/lib/api";

/** The dialogs and the panel the floor opens: which is open, and for which table or reservation. */
export function useFloorDialogs() {
  const [bookingTable, setBookingTable] = useState<FloorTable | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [walkIn, setWalkIn] = useState<{ open: boolean; table: FloorTable | null }>({ open: false, table: null });
  const [printOpen, setPrintOpen] = useState(false);
  const [addingHours, setAddingHours] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [freeTable, setFreeTable] = useState<FloorTable | null>(null);

  /** A new reservation, at this table or anywhere. */
  const book = (table: FloorTable | null) => {
    setBookingTable(table);
    setBookingOpen(true);
  };

  return {
    bookingTable,
    setBookingTable,
    bookingOpen,
    setBookingOpen,
    book,
    walkIn,
    setWalkIn,
    printOpen,
    setPrintOpen,
    addingHours,
    setAddingHours,
    openId,
    setOpenId,
    freeTable,
    setFreeTable,
  };
}

export type FloorDialogs = ReturnType<typeof useFloorDialogs>;
