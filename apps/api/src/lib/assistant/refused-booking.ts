import { fail } from "./tool-support";
import { list, type TableView } from "./views";
import type { VenueAnswer } from "./venue-api";

/**
 * The answer of a booking the API refused. A refusal that names tables the engine could join (`details.joinable`, ids)
 * gives the model their names and their area, so it can offer them or the nearest times without a lookup.
 */
export function refusedBooking(answer: Extract<VenueAnswer, { ok: false }>, known: readonly TableView[]) {
  const ids = typeof answer.details === "object" && answer.details !== null ? list((answer.details as { joinable?: unknown }).joinable) : [];
  const tables = ids.map((id) => known.find((table) => table.id === id)).filter((table): table is TableView => table !== undefined);
  if (tables.length === 0) return fail(answer.code);
  const zone = tables[0]?.zone;
  return { ...fail(answer.code), joinable: tables.map((table) => table.name), ...(zone && tables.every((table) => table.zone === zone) ? { zone } : {}) };
}
