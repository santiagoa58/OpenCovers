import { z } from "zod";

/** The most reservations one answer lists, and so the most one call can change: the model names them by id. */
export const MAX_ROWS = 200;

export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Calendar date, YYYY-MM-DD, in the venue's time zone");
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("Time of day, 24-hour HH:MM");
export const partySize = z.number().int().min(1).max(500).describe("Number of guests");
// An id goes into a request path, so it is one path segment of plain characters and nothing else.
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const reservationId = id.describe("Reservation id, taken from a tool result");
export const tables = z
  .array(z.string().min(1).max(100))
  .max(20)
  .describe("Table ids (or exact table names) from listTables, getFloorStatus or findFreeTables");
export const guestName = z.string().trim().min(1).max(200).describe("Guest name");
export const note = z.string().trim().max(500).describe("Note for the staff (allergies, occasion, seating wishes)");
export const STATUSES = ["booked", "seated", "attended", "no_show", "cancelled"] as const;
/** A search with no last day ends here: after every date a reservation can have. */
export const NO_LAST_DAY = "9999-12-30";
