import { useVenueConfig } from "@/hooks/use-venue-config";
import type { Table } from "@/lib/api";
import { minutesOf, type PlanRow } from "@/lib/seating-draft";
import { busiestTime, busyTimes, hereAt, partiesAtTable, stepAtOrAfter } from "./plan-at";
import { roomTables, timelineRange } from "./timeline-layout";
import type { PlanView } from "./use-plan-view";

/**
 * The moment the schedule and the room look at, and the party and table picked out in both. A tap picks a party out,
 * and a tap on the party picked out opens it.
 */
export function usePlanMoment(venueId: string, inView: PlanRow[], tables: Table[], view: PlanView) {
  const step = useVenueConfig(venueId).data?.slotIntervalMinutes ?? 15;
  const present = inView.filter((row) => row.elsewhere !== "gone");
  const range = timelineRange(present);
  const times = busyTimes(present, range.first, range.last, step);
  const lastStep = times.at(-1)?.at ?? range.first;
  // Until the person moves it, the time is where the most guests are; and it stays in the part of the day on screen.
  const at = Math.min(Math.max(view.at ?? busiestTime(times) ?? range.first, range.first), lastStep);
  const room = roomTables(present, tables);
  const selectedRow = present.find((row) => row.ref === view.selected) ?? null;

  function pickParty(ref: string) {
    const row = present.find((one) => one.ref === ref);
    if (!row) return;
    if (view.selected === ref) {
      view.setOpenRef(ref);
      return;
    }
    view.setSelected(ref);
    view.setTable(null);
    if (!hereAt(row, at)) view.setAt(Math.min(stepAtOrAfter(minutesOf(row.time), range.first, step), lastStep));
  }

  function pickTable(id: string) {
    const [party] = partiesAtTable(present, id, at);
    if (party && party.ref === view.selected) {
      view.setOpenRef(party.ref);
      return;
    }
    view.setTable(id);
    view.setSelected(party?.ref ?? null);
  }

  return {
    present,
    range,
    step,
    times,
    at,
    setAt: (minute: number) => view.setAt(minute),
    /** The tables of the room, in the order the plan lists them. */
    room,
    free: room.filter((table) => partiesAtTable(present, table.id, at).length === 0).length,
    selected: selectedRow?.ref ?? null,
    /** The tables to point out in the room: those of the party picked out, and the one tapped. */
    pointed: [...(selectedRow?.tables ?? []), ...(view.table ? [view.table] : [])].filter((id) => tables.some((table) => table.id === id)),
    table: view.table,
    pickParty,
    pickTable,
  };
}

export type PlanMoment = ReturnType<typeof usePlanMoment>;
