import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { nextFreeFrom, slotAt } from "@/components/reservation/time-options";
import type { Availability } from "@/lib/api";
import { EMPTY_FORM, type FormValues } from "./new-reservation-model";
import type { Refusal } from "./refusal";

export type BookingStart = { date: string; time: string; partySize: number; tableIds: string[] };

/**
 * What the host has entered so far. The form starts over each time it opens, from what it was opened with. Only
 * opening does that: the live floor's clock moves on while a host is typing, and a new minute must not wipe the
 * booking they are taking.
 */
export function useBookingDraft(open: boolean, start: BookingStart) {
  const [selected, setSelected] = useState<string[]>([]);
  // The engine picks the tables unless the host asks for particular ones.
  const [choosing, setChoosing] = useState(false);
  // The form starts from the day and time being looked at; both can be changed here without leaving it.
  const [when, setWhen] = useState({ date: start.date, time: start.time });
  const [partySize, setPartySize] = useState(start.partySize);
  const [noteOpen, setNoteOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The time the form opened with is "now" more often than a slot; it moves to the venue's grid until the host picks one.
  const timeTouched = useRef(false);
  const form = useForm<FormValues>({ defaultValues: EMPTY_FORM });
  const { reset } = form;

  const openedWith = useRef(start);
  openedWith.current = start;
  useEffect(() => {
    if (!open) return;
    const from = openedWith.current;
    reset(EMPTY_FORM);
    setSelected(from.tableIds);
    setChoosing(from.tableIds.length > 0);
    setPartySize(from.partySize);
    setNoteOpen(false);
    setTried(false);
    setRefusal(null);
    setWhen({ date: from.date, time: from.time });
    timeTouched.current = false;
  }, [open, reset]);

  const snapTime = useCallback((time: string) => setWhen((prev) => ({ ...prev, time })), []);
  const setTime = (time: string) => {
    timeTouched.current = true;
    setRefusal(null);
    snapTime(time);
  };
  const setDate = (date: string) => {
    setRefusal(null);
    setWhen((prev) => ({ ...prev, date }));
  };

  return {
    form, date: when.date, time: when.time, setTime, setDate, snapTime, timeTouched,
    selected, setSelected, choosing, setChoosing, partySize, setPartySize,
    noteOpen, setNoteOpen, tried, setTried, refusal, setRefusal,
  };
}

export type BookingDraft = ReturnType<typeof useBookingDraft>;

/**
 * Moves a time that is not on the venue's grid to the first free slot after it, until the host picks one. On opening,
 * a time that is full for the party moves on too, so the form starts on a time it can book; once the form has opened,
 * a full time stays, as the host may be changing the party for it. A form opened on chosen tables keeps its time.
 */
export function useSnapToGrid(open: boolean, slots: Availability | undefined, draft: BookingDraft) {
  const { time, timeTouched, snapTime, selected } = draft;
  const opening = useRef(true);
  useEffect(() => {
    if (!open) opening.current = true;
  }, [open]);
  useEffect(() => {
    if (!open || !slots) return;
    const first = opening.current;
    opening.current = false;
    if (timeTouched.current) return;
    const slot = slotAt(slots, time);
    if (slot && (slot.available || !first || selected.length > 0)) return;
    const next = nextFreeFrom(slots, time);
    if (next) snapTime(next);
  }, [open, slots, time, timeTouched, snapTime, selected.length]);
}
