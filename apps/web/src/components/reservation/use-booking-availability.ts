import { useQuery } from "@tanstack/react-query";
import { nearestFree, slotAt } from "@/components/reservation/time-options";
import { useAvailability } from "@/hooks/use-availability";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { api, type Availability, type Table, type TableAvailability } from "@/lib/api";
import { bookingMinutes } from "@/lib/planning-conflicts";
import { idsOf, seatsOf, type TableChoice, tableChoices, unavailableChosen } from "@/lib/table-choices";

type BookingAsk = {
  venueId: string;
  open: boolean;
  date: string;
  time: string;
  partySize: number;
  selected: string[];
  choosing: boolean;
};

/** What the tables say about the party: what the host chose, what is held, what would fit. */
function tableFacts(
  { tables, held, selected, choosing, partySize, validParty }: {
    tables: Table[];
    held: TableAvailability[] | undefined;
    selected: string[];
    choosing: boolean;
    partySize: number;
    validParty: boolean;
  },
) {
  const statuses = new Map((held ?? []).map((table) => [table.id, table]));
  const takenIds = new Set((held ?? []).filter((table) => !table.available).map((table) => table.id));
  // What can be chosen then: the floor layout on at that time may close tables or join them.
  const choices = tableChoices(tables, held, selected);
  const blocked = choosing ? unavailableChosen(choices, selected) : [];
  const isTaken = (id: string) => statuses.get(id)?.available !== true && !blocked.some((table) => table.id === id);
  return {
    choices,
    blocked,
    takenSelected: choosing && Boolean(held) && selected.some(isTaken),
    tooSmall: choosing && selected.length > 0 && validParty && partySize > seatsOf(choices, selected),
    // A booking left to the engine gets one table or none (ADR-0035): tables it would have to join do not count.
    // No table or declared join seats the party at all, whatever is held, and the host leaves the choice to the engine
    // (which joins nothing): no time of the day can take it. Tables picked by hand may be joined by the host.
    seatsNobody: !choosing && validParty && Boolean(held) && tables.length > 0 && !choices.some((choice) => !choice.unavailable && choice.seats >= partySize),
    noTableFits: validParty && Boolean(held) && tables.length > 0 && !oneFits(choices, partySize, takenIds),
  };
}

/** Whether one free table, or one join the floor layout declares, seats the party. */
const oneFits = (choices: TableChoice[], partySize: number, taken: ReadonlySet<string>) =>
  choices.some((choice) => !choice.unavailable && choice.seats >= partySize && !idsOf(choice).some((id) => taken.has(id)));

/** The day's times with none of them free: what a party that no single table seats is offered (the day counts joins). */
const allFull = (slots: Availability | undefined): Availability | undefined =>
  slots && Object.fromEntries(Object.entries(slots).map(([service, list]) => [service, list.map((slot) => ({ ...slot, available: false }))]));

/** What the day and the tables say about the booking being taken: free times, held tables, what fits. */
export function useBookingAvailability({ venueId, open, date, time, partySize, selected, choosing }: BookingAsk) {
  const tables = useTables(venueId).data?.tables ?? [];
  const { data: config } = useVenueConfig(venueId);
  const validParty = Number.isFinite(partySize) && partySize >= 1;
  const dayAvailability = useAvailability(open && validParty && date ? venueId : null, date, validParty ? partySize : 1);
  const tableAvailability = useQuery({
    queryKey: ["table-availability", venueId, date, time, partySize],
    queryFn: () => api.getTableAvailability(venueId, date, time, partySize),
    enabled: open && Boolean(date && time) && validParty,
  });
  const facts = tableFacts({ tables, held: tableAvailability.data?.tables, selected, choosing, partySize, validParty });
  // A staff booking joins no tables by itself (ADR-0033, ADR-0035), so the day's free times mean nothing to a party no table seats.
  const slots = facts.seatsNobody ? allFull(dayAvailability.data?.availability) : dayAvailability.data?.availability;
  const slot = slotAt(slots, time);
  const closedDay = Boolean(slots) && Object.values(slots ?? {}).every((list) => list.length === 0);

  return {
    ...facts,
    tables,
    config,
    validParty,
    slots,
    tableAvailability,
    duration: bookingMinutes(config?.turnTimes, validParty ? partySize : 1),
    slot,
    closedDay,
    offHours: Boolean(slots) && !closedDay && Boolean(time) && !slot,
    nearest: slot && !slot.available ? nearestFree(slots, time) : undefined,
  };
}

export type BookingAvailability = ReturnType<typeof useBookingAvailability>;
