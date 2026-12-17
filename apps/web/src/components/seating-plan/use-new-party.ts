import { useState } from "react";
import { focusFirstError } from "@/lib/focus-first-error";
import { bookingMinutes } from "@/lib/planning-conflicts";
import type { NewParty, PlanRow } from "@/lib/seating-draft";
import type { PlanState } from "./use-plan";

/** The party being typed in for the plan: its fields, the row it would be, and what is sent when it is complete. */
export function useNewParty(id: string, state: PlanState, onAdd: (party: NewParty) => void) {
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [time, setTime] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [stay, setStay] = useState<number | null>(null);
  const [tables, setTables] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState(false);
  const validSize = Number.isInteger(partySize) && partySize >= 1;
  const usual = bookingMinutes(state.turnTimes, validSize ? partySize : 1);
  const draft: PlanRow = {
    ref: id,
    stored: null,
    name,
    contact,
    note,
    time: time || "00:00",
    partySize: validSize ? partySize : 0,
    stay: stay ?? usual,
    tables,
    pinned: false,
    seated: false,
    members: [],
    byHand: false,
    changed: [],
    elsewhere: null,
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!time || !validSize) return focusFirstError(event.currentTarget as HTMLElement);
    onAdd({
      clientId: crypto.randomUUID(),
      name: name.trim(),
      ...(contact.trim() ? { contact: contact.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      time,
      partySize,
      ...(stay === null ? {} : { stay }),
      tables,
      ...(tables.length ? { pinned: true as const } : {}),
    });
  }

  return {
    ...{ name, setName, contact, setContact, note, setNote, time, setTime, partySize, setPartySize },
    ...{ stay, setStay, tables, setTables, picking, setPicking, tried, setTried },
    validSize,
    usual,
    draft,
    submit,
  };
}

export type NewPartyForm = ReturnType<typeof useNewParty>;
