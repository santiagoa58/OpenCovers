import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { FloorTable, Reservation } from "@/lib/api";
import { pendingTargets } from "@/lib/deferred";

/** The kind of a cancel that waits for Undo (`lib/deferred.ts`). Its targets are reservation ids. */
export const CANCEL_KIND = "reservation-cancel";

export const cancelId = (reservationId: string) => `reservation:${reservationId}`;

type AgendaData = { reservations: Reservation[] };
type FloorData = { tables: FloorTable[]; live?: boolean };

function paintAgenda(data: AgendaData | undefined, id: string, status: string): AgendaData | undefined {
  if (!data?.reservations?.some((r) => r.id === id && r.status !== status)) return data;
  return { ...data, reservations: data.reservations.map((r) => (r.id === id ? { ...r, status } : r)) };
}

function paintReservation(r: Reservation | undefined, id: string, status: string): Reservation | undefined {
  return r && r.id === id && r.status !== status ? { ...r, status } : r;
}

function paintFloor(data: FloorData | undefined, id: string, status: string): FloorData | undefined {
  if (!data?.tables?.some((table) => table.reservationId === id)) return data;
  return {
    ...data,
    tables: data.tables.map((table): FloorTable => {
      if (table.reservationId !== id) return table;
      if (status === "seated") return { ...table, state: "seated" };
      if (status === "booked") return { ...table, state: "reserved", overdue: undefined };
      const { reservationId: _r, guestName: _g, partySize: _p, time: _t, until: _u, overdue: _o, ...rest } = table;
      return { ...rest, occupied: false, state: "free" };
    }),
  };
}

/** The same change on whatever one query holds: a day of the agenda, one reservation or the floor. */
export function paintQuery(key: QueryKey, data: unknown, id: string, status: string): unknown {
  if (key[0] === "agenda") return paintAgenda(data as AgendaData | undefined, id, status);
  if (key[0] === "reservation") return paintReservation(data as Reservation | undefined, id, status);
  if (key[0] === "floor") return paintFloor(data as FloorData | undefined, id, status);
  return data;
}

export const PAINTED = ["agenda", "reservation", "floor"];
const overlaid = new WeakSet<QueryClient>();

/**
 * A cancel that waits for Undo has not reached the server, so every refetch in that window (the live floor asks
 * every 20 seconds, and any other change refreshes the lists) would bring the reservation back as booked. While a
 * cancel waits, fresh data is painted cancelled again as it arrives.
 */
export function overlayWaitingCancels(queryClient: QueryClient) {
  if (overlaid.has(queryClient)) return;
  overlaid.add(queryClient);
  queryClient.getQueryCache().subscribe((event) => {
    // `manual` marks our own setQueryData: painting must not answer itself.
    if (event.type !== "updated" || event.action.type !== "success" || event.action.manual) return;
    const key = event.query.queryKey;
    if (!PAINTED.includes(key[0] as string)) return;
    const ids = pendingTargets(CANCEL_KIND);
    if (ids.length === 0) return;
    const fresh = event.query.state.data;
    const painted = ids.reduce((data, id) => paintQuery(key, data, id, "cancelled"), fresh);
    if (painted !== fresh) queryClient.setQueryData(key, painted);
  });
}
