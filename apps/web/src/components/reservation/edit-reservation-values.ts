import type { QueryClient } from "@tanstack/react-query";
import type { Consent, Reservation } from "@/lib/api";
import { parseReservationCommentary } from "@/lib/reservation-commentary";

export interface EditValues {
  name: string;
  date: string;
  time: string;
  partySize: number;
  consent: Consent;
  rating: string;
  commentary: string;
}

export const NO_RATING = "none";

export function toValues(reservation: Reservation | null): EditValues {
  return {
    name: reservation?.guest.name ?? "",
    date: reservation?.date ?? "",
    time: reservation?.time ?? "",
    partySize: reservation?.partySize ?? 1,
    consent: reservation?.guest.consent ?? "unknown",
    rating: reservation?.rating ? String(reservation.rating) : NO_RATING,
    commentary: parseReservationCommentary(reservation?.commentary).note ?? "",
  };
}

/** An edit can move a booking in time, size and tables: every screen that shows them asks again. */
export function refreshAfterEdit(queryClient: QueryClient, venueId: string, reservationId: string) {
  const keys: unknown[][] = [
    ["agenda", venueId],
    ["floor", venueId],
    ["availability", venueId],
    ["pacing", venueId],
    ["reservation", venueId, reservationId],
    ["table-availability", venueId],
    ["layouts", venueId],
  ];
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
