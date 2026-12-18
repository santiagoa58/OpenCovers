import { and, eq, inArray } from "drizzle-orm";
import { reservations } from "../db/schema";
import { loadLayoutRoom } from "./layouts";
import { servicesOf, venueOf } from "./reservation-channel";
import { servesDate } from "./reservation-rules";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import type { Db } from "./reservation-types";
import { serviceWindow, toTime, toTimestamp } from "./time";

export interface PacingSlot {
  time: string;
  capacity: number;
  covers: number;
}

export interface PacingService {
  service: string;
  slots: PacingSlot[];
}

function slotTimestamp(date: string, minutes: number, timezone: string): Date {
  const day = Math.floor(minutes / (24 * 60));
  const minuteOfDay = minutes % (24 * 60);
  const ts = toTimestamp(date, toTime(minuteOfDay), timezone);
  return new Date(ts.getTime() + day * 86400000);
}

export async function getPacing(
  db: Db,
  venueId: string,
  date: string,
): Promise<PacingService[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const servicesRows = await servicesOf(db, venueId);
  const layout = await loadLayoutRoom(db, venueId, venue.timezone, toTimestamp(date, "00:00", venue.timezone));
  const capacityAt = (point: Date) => layout.unitsWith(layout.at(point).changes).reduce((sum, unit) => sum + unit.seats, 0);
  const activeReservations = await db
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
        // TODO(availability): only reservations dated `date` count, but a service that crosses midnight has slots after it
        // (m >= 1440). A party booked at 00:30 is dated the next day, so those slots show capacity and `covers` 0. No test
        // checks covers past midnight. Also read the next day's reservations that fall inside the service.
        eq(reservations.date, date),
        inArray(reservations.status, ACTIVE_STATUSES),
      ),
    );
  const result: PacingService[] = [];
  for (const service of servicesRows) {
    if (!servesDate(service, date)) continue;
    const { start, end } = serviceWindow(service.openStart, service.openEnd);
    const slots: PacingSlot[] = [];
    for (let m = start; m < end; m += venue.slotIntervalMinutes) {
      const point = slotTimestamp(date, m, venue.timezone);
      const covers = activeReservations
        .filter((r) => r.startsAt <= point && r.endsAt > point)
        .reduce((sum, r) => sum + r.partySize, 0);
      slots.push({ time: toTime(m % (24 * 60)), capacity: capacityAt(point), covers });
    }
    result.push({ service: service.name, slots });
  }
  return result;
}
