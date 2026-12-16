import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { nearestFree } from "@/components/reservation/time-options";
import { useAvailability } from "@/hooks/use-availability";
import { useTables } from "@/hooks/use-tables";
import { api, type Availability, type Reservation, type Table, type TableAvailability } from "@/lib/api";
import { bestFit, seatsOf, tableChoices, unavailableChosen } from "@/lib/table-choices";
import { takenTables } from "./table-picker-model";

type When = { date: string; time: string; partySize: number };

/** Up to three free times of the day, the nearest to `time` first. */
function freeTimesNear(slots: Availability | undefined, time: string): string[] {
  const found: string[] = [];
  let rest = slots;
  for (let i = 0; i < 3; i++) {
    const next = nearestFree(rest, time);
    if (!next) break;
    found.push(next);
    rest = Object.fromEntries(Object.entries(rest ?? {}).map(([name, list]) => [name, list.filter((slot) => slot.time !== next)]));
  }
  return found.sort();
}

/** Whether the edit moves a party that holds tables: only then can its tables stop doing. */
function movesHeldTables(reservation: Reservation | null, when: When): boolean {
  if (!reservation || (reservation.status !== "booked" && reservation.status !== "seated")) return false;
  if ((reservation.tables ?? []).length === 0) return false;
  const valid = Boolean(when.date) && /^\d{2}:\d{2}$/.test(when.time) && Number.isFinite(when.partySize) && when.partySize >= 1;
  const moved = when.date !== reservation.date || when.time !== reservation.time || when.partySize !== reservation.partySize;
  return valid && moved;
}

/** What the tables say then: nothing to do, or why the held ones will not do and which free ones would. */
function verdict(tables: Table[], entries: TableAvailability[], held: string[], keeps: string[], partySize: number) {
  const choices = tableChoices(tables, entries, held, keeps);
  // The API leaves this party's own tables out, so every table held then is held by somebody else.
  const taken = takenTables(choices, entries, []);
  const stillFree = held.every((id) => !taken.has(id)) && unavailableChosen(choices, held, keeps).length === 0;
  if (stillFree && seatsOf(choices, held) >= partySize) return null;
  // Why the tables it holds will not do: somebody else has them then, or they are too small for the party now.
  const reason: "taken" | "small" = stillFree ? "small" : "taken";
  return { reason, picked: bestFit(choices, partySize, new Set(taken.keys())) };
}

/**
 * The tables of an edit that moves the party in time or changes its size. While the tables it holds still seat it
 * then, nothing changes. When they do not, a free table is picked for the host, who can choose another; when none is
 * free, the nearest free times of the day are what to offer.
 */
export function useEditTables(venueId: string, reservation: Reservation | null, when: When) {
  const held = reservation?.tables ?? [];
  const asks = movesHeldTables(reservation, when);
  const tables = useTables(asks ? venueId : null).data?.tables ?? [];
  const availability = useQuery({
    queryKey: ["table-availability", venueId, when.date, when.time, when.partySize, reservation?.id],
    queryFn: () => api.getTableAvailability(venueId, when.date, when.time, when.partySize, reservation?.id),
    enabled: asks,
  });
  const day = useAvailability(asks ? venueId : null, when.date, when.partySize);
  // What the host chose, for the moment and size it was chosen at: a new time or size starts again from the pick.
  const [chosen, setChosen] = useState<{ at: string; tables: string[] } | null>(null);
  const at = `${when.date} ${when.time} ${when.partySize}`;

  const keeps = reservation?.status === "seated" ? held : [];
  const entries = availability.data?.tables;
  const found = asks && entries && tables.length > 0 ? verdict(tables, entries, held, keeps, when.partySize) : null;
  if (!found || !entries) return { needed: false as const, checking: asks && availability.isPending };
  const { reason, picked } = found;
  return {
    needed: true as const,
    checking: false,
    reason,
    tables,
    held,
    availability: entries,
    keeps,
    picked,
    selected: chosen?.at === at ? chosen.tables : picked,
    choose: (next: string[]) => setChosen({ at, tables: next }),
    freeTimes: picked.length === 0 ? freeTimesNear(day.data?.availability, when.time) : [],
  };
}

export type EditTables = ReturnType<typeof useEditTables>;
