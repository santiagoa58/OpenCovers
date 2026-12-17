import { ApiError } from "@/lib/api";

/** Reservations still hold the table: how many, and the date of the first. Both missing when the answer did not say. */
export interface TableInUse {
  reservations?: number;
  nextDate?: string;
}

/** The refusal of a table removal, or null for any other failure. */
export function tableInUse(err: unknown): TableInUse | null {
  if (!(err instanceof ApiError) || err.code !== "table_in_use") return null;
  const { reservations, nextDate } = err.details ?? {};
  const counted = typeof reservations === "number" && Number.isInteger(reservations) && reservations > 0;
  const dated = typeof nextDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nextDate);
  return counted && dated ? { reservations, nextDate } : {};
}
