import { useState } from "react";
import type { Reservation } from "@/lib/api";

/** The reservation each row dialog is open for: null while it is closed. */
export function useRowTargets() {
  const [editing, setEditing] = useState<Reservation | null>(null);
  const [assigning, setAssigning] = useState<Reservation | null>(null);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [tracing, setTracing] = useState<Reservation | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  return { editing, setEditing, assigning, setAssigning, cancelling, setCancelling, tracing, setTracing, openId, setOpenId };
}

export type RowTargets = ReturnType<typeof useRowTargets>;
