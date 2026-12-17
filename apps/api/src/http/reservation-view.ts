import type { Context } from "hono";
import { db } from "../db/client";
import { getReservation, type Reservation, type WriteResult } from "../lib/reservations";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export async function writeResponse(c: Context<AppEnv>, result: WriteResult, venueId: string) {
  if (!result.ok) return sendError(c, result.code, result.details && { details: result.details });
  const reservation = await getReservation(db, venueId, result.id);
  if (!reservation) return sendError(c, "reservation_not_found");
  return c.json(toApi(reservation, venueId), 200);
}

export function toApi(reservation: Reservation, venueId: string) {
  return {
    id: reservation.id,
    venueId,
    date: reservation.date,
    time: reservation.time,
    service: reservation.service,
    zone: reservation.zone,
    partySize: reservation.partySize,
    status: reservation.status,
    durationMinutes: reservation.durationMinutes,
    version: reservation.version,
    bookedVia: reservation.bookedVia,
    basis: reservation.basis,
    ownerPrincipal: reservation.ownerPrincipal,
    guest: {
      name: reservation.guestName || undefined,
      contact: reservation.guestContact || undefined,
      guestId: reservation.guestId ?? undefined,
      consent: reservation.consent,
      consentRecordedAt: reservation.consentRecordedAt ?? undefined,
    },
    rating: reservation.rating ?? null,
    ratingRecordedAt: reservation.ratingRecordedAt ?? null,
    commentary: reservation.commentary,
    reconfirmation: reservation.reconfirmation,
    reconfirmationRecordedAt: reservation.reconfirmationRecordedAt ?? null,
    guestLocale: reservation.guestLocale ?? null,
    joined: reservation.joined ?? undefined,
    createdAt: reservation.createdAt,
    tables: reservation.tableIds,
  };
}
