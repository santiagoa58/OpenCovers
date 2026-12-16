import { and, eq, gt, lt, ne } from "drizzle-orm";
import { reservations, tableAllocations } from "../db/schema";
import { type Unavailable, withinDay } from "./layout-room";
import { loadLayoutRoom } from "./layouts";
import { venueOf } from "./reservation-channel";
import { bookingWindow } from "./reservation-rules";
import type { Db } from "./reservation-types";
import { formatTime } from "./time";

export interface TableAvailability {
  id: string;
  available: boolean;
  reservedBy?: string;
  reservedUntil?: string;
  /** The layout on at that time does not offer it for the whole visit (ADR-0032). */
  unavailable?: { reason: Unavailable["reason"]; until: string | null };
  /** It is one table with others then: they are taken together, and have these seats. */
  joined?: { tables: string[]; seats: number };
}

/**
 * Availability for an entire party's seating interval, not just its arrival instant. `except` leaves one reservation's
 * own tables out of what is held: a party being moved does not stand in its own way.
 */
export async function getTableAvailability(
  db: Db,
  venueId: string,
  date: string,
  time: string,
  partySize: number,
  except?: string,
): Promise<TableAvailability[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const { startsAt, endsAt } = bookingWindow(venue, { date, time, partySize, zone: "", walkIn: false });
  const [layout, overlapping] = await Promise.all([
    loadLayoutRoom(db, venueId, venue.timezone, startsAt),
    db.select({
      tableId: tableAllocations.tableId,
      guestName: reservations.guestName,
      endsAt: tableAllocations.endsAt,
    })
      .from(tableAllocations)
      .innerJoin(reservations, eq(tableAllocations.reservationId, reservations.id))
      .where(and(
        eq(tableAllocations.venueId, venueId),
        eq(tableAllocations.active, true),
        lt(tableAllocations.startsAt, endsAt),
        gt(tableAllocations.endsAt, startsAt),
        except === undefined ? undefined : ne(tableAllocations.reservationId, except),
      )),
  ]);
  const occupied = new Map(overlapping.map((a) => [a.tableId, a]));
  const units = new Map(layout.unitsDuring(startsAt, endsAt).flatMap((unit) => unit.members.map((id) => [id, unit] as const)));
  return layout.book.tables.flatMap(({ id, layoutOnly }): TableAvailability[] => {
    const unit = units.get(id);
    if (!unit) {
      // An extra table that is not out is not in the room at all.
      if (layoutOnly) return [];
      const [why] = layout.whyUnavailable([id], startsAt, endsAt);
      const until = withinDay(layout.book.services, why?.until ?? null, startsAt, venue.timezone);
      return [{ id, available: false, unavailable: { reason: why?.reason ?? "closed", until: until && formatTime(until, venue.timezone) } }];
    }
    const joined = unit.members.length > 1 ? { joined: { tables: unit.members, seats: unit.seats } } : {};
    // Joined tables are free together or not at all. Who holds them is said on the table that is held.
    const held = occupied.get(id);
    return [
      held
        ? { id, available: false, reservedBy: held.guestName || undefined, reservedUntil: formatTime(held.endsAt, venue.timezone), ...joined }
        : { id, available: !unit.members.some((member) => occupied.has(member)), ...joined },
    ];
  });
}
