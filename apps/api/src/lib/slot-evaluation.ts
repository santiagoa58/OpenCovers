import { and, eq, gt, lt } from "drizzle-orm";
import { tableAllocations } from "../db/schema";
import type { LayoutRoom } from "./layout-room";
import { loadLayoutRoom } from "./layouts";
import { bookingWindow, serviceReasons, timeReasons } from "./reservation-rules";
import { fitTables, largestParty, unseatedBetween } from "./reservation-tables";
import type { ChannelVenue, Db, Reason, ServiceRow, SlotRequest, VenueRow } from "./reservation-types";

/** What a stretch of time holds: enough to judge every start in it without asking the database again. */
interface RoomSpan {
  layout: LayoutRoom;
  holds: { tableId: string; startsAt: Date; endsAt: Date }[];
  /** Parties without a table, which count against the overbooking allowance. */
  unseated: { partySize: number; startsAt: Date; endsAt: Date }[];
}

async function loadRoom(db: Db, venue: VenueRow, from: Date, until: Date): Promise<RoomSpan> {
  const [layout, holds, unseated] = await Promise.all([
    loadLayoutRoom(db, venue.id, venue.timezone, from),
    db
      .select({ tableId: tableAllocations.tableId, startsAt: tableAllocations.startsAt, endsAt: tableAllocations.endsAt })
      .from(tableAllocations)
      .where(
        and(
          eq(tableAllocations.venueId, venue.id),
          eq(tableAllocations.active, true),
          lt(tableAllocations.startsAt, until),
          gt(tableAllocations.endsAt, from),
        ),
      ),
    venue.overbookingCeiling > 0 ? unseatedBetween(db, venue.id, from, until) : [],
  ]);
  return { layout, holds, unseated };
}

const during = (span: { startsAt: Date; endsAt: Date }, startsAt: Date, endsAt: Date) => span.startsAt < endsAt && span.endsAt > startsAt;

/** Every reason that rules one start out, from what `room` holds. `room` has to cover the whole visit. */
function reasonsIn(room: RoomSpan, venue: ChannelVenue, serviceRows: ServiceRow[], request: SlotRequest): Reason[] {
  const { startsAt, endsAt } = bookingWindow(venue, request);
  const { service, reasons } = timeReasons(venue, serviceRows, request, startsAt, Date.now());
  reasons.push(...serviceReasons(service, request));
  const fit = fitTables(
    room.layout.unitsDuring(startsAt, endsAt).filter((unit) => !request.zone || unit.zone === request.zone),
    largestParty(room.layout, request.zone),
    new Set(room.holds.filter((hold) => during(hold, startsAt, endsAt)).map((hold) => hold.tableId)),
    request.partySize,
    request.zone,
  );
  if (fit.ok) return reasons;
  if (fit.reason.code === "no_suitable_table" && !request.walkIn) {
    const used = room.unseated.filter((party) => during(party, startsAt, endsAt)).reduce((sum, party) => sum + party.partySize, 0);
    if (used + request.partySize <= venue.overbookingCeiling) return reasons;
  }
  return [...reasons, fit.reason];
}

/** `reasonsIn` for several starts over one read of the room. */
export async function evaluateSlots(db: Db, venue: ChannelVenue, serviceRows: ServiceRow[], requests: SlotRequest[]): Promise<Reason[][]> {
  if (requests.length === 0) return [];
  const windows = requests.map((request) => bookingWindow(venue, request));
  const from = new Date(Math.min(...windows.map((window) => window.startsAt.getTime())));
  const until = new Date(Math.max(...windows.map((window) => window.endsAt.getTime())));
  const room = await loadRoom(db, venue, from, until);
  return requests.map((request) => reasonsIn(room, venue, serviceRows, request));
}
