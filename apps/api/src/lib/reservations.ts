import { and, count, eq, gt, gte, inArray, lt, ne, notExists, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  events,
  idempotencyKeys,
  reservations,
  services,
  tableAllocations,
  tables,
  tombstones,
  venues,
} from "../db/schema";
import * as schema from "../db/schema";
import { countBlocklistEntries } from "./blocklist";
import { blockedRange } from "./booking-policy";
import { normalizeCommentary } from "./commentary";
import { consentColumns, type Consent } from "./consent";
import { normalizeContact, venueCountry } from "./contact";
import { linkGuest } from "./guests";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import type { Origin } from "./origin";
import { ratingColumns, type Rating } from "./rating";
import { reconfirmationColumns, type Reconfirmation } from "./reconfirmation";
import { heldSeats, loadLayoutRoom, unavailableDetails } from "./layouts";
import { NO_CHANGES, withinDay, type LayoutRoom, type Unavailable, type Unit } from "./layout-room";
import { linkWorks, mintLink, revokeForCancel, rotateLink } from "./self-service";
import { lockPlanner, tablesExist } from "./table-locks";
import { pickTables } from "./table-pick";
import {
  addDays,
  formatTime,
  isCalendarDate,
  isoWeekday,
  localDateTime,
  normalizeMinute,
  nowInTimezone,
  serviceWindow,
  toMinutes,
  toTime,
  toTimestamp,
} from "./time";
import { turnMinutes } from "./turn-times";

export type Db = NodePgDatabase<typeof schema>;
type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface CreateReservationInput {
  date: string;
  time: string;
  durationMinutes?: number;
  partySize: number;
  tableIds?: string[];
  zone?: string;
  initialStatus?: "booked" | "seated";
  guestName?: string;
  guestContact?: string;
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  reconfirmation?: Reconfirmation;
  bookedVia?: string;
  basis?: string;
  ownerPrincipal?: string;
  /** ADR-0024: set by the public create only. Stored once. */
  guestLocale?: string | null;
  channel?: Channel;
  origin?: Origin | null;
}

/** The online limits of ADR-0017 that tighten a venue's own rules for the public channel. */
export interface OnlineRules {
  services: string[] | null;
  weekdays: number[] | null;
  minPartySize: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxAdvanceDays: number | null;
  maxOpenBookingsPerContact: number | null;
}

/** A venue as a channel sees it. `refusePast` is set for the public channel: it never takes a start earlier than now. */
export type ChannelVenue = VenueRow & { refusePast?: boolean };

export type Channel = { kind: "staff" } | { kind: "public"; rules: OnlineRules };

const STAFF: Channel = { kind: "staff" };

export interface WalkInInput {
  date?: string;
  time?: string;
  partySize: number;
  tableIds?: string[];
  zone?: string;
  guestName?: string;
  guestContact?: string;
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  bookedVia?: string;
  basis?: string;
  ownerPrincipal?: string;
  origin?: Origin | null;
}

export interface ModifyReservationInput {
  date?: string;
  time?: string;
  guestName?: string;
  partySize?: number;
  tableIds?: string[];
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  reconfirmation?: Reconfirmation;
  selfService?: SelfServiceWrite & { version: number; rules: OnlineRules };
  origin?: Origin | null;
}

/** A guest write through a self-service link (ADR-0017). The checks run inside the write transaction. */
export interface SelfServiceWrite {
  linkId: string;
  cutoffMinutes: number;
}

export interface Reservation {
  id: string;
  date: string;
  time: string;
  service: string;
  zone: string;
  partySize: number;
  status: string;
  /** Actual stored table allocation, which can differ from the venue's new default. */
  durationMinutes: number;
  version: number;
  bookedVia: string;
  basis: string;
  ownerPrincipal: string;
  guestName: string;
  guestContact: string;
  guestId: string | null;
  consent: Consent;
  consentRecordedAt: string | null;
  rating: Rating | null;
  ratingRecordedAt: string | null;
  commentary: string;
  reconfirmation: Reconfirmation;
  reconfirmationRecordedAt: string | null;
  guestLocale: string | null;
  tableIds: string[];
}

export interface Event {
  id: number;
  type: string;
  reservationId: string;
  version: number;
  tombstoneHash?: string;
  occurredAt: string;
}

export interface AvailabilitySlot {
  time: string;
  available: boolean;
  type: string;
}

export type Reason =
  | {
      code: "outside_hours";
      message: string;
      details: { rule: "hours"; services: { name: string; openStart: string; openEnd: string }[] };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "weekday";
        date: string;
        weekday: number;
        services: { name: string; openStart: string; openEnd: string; days: number[] }[];
      };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "slot_grid";
        service: string;
        openStart: string;
        openEnd: string;
        slotIntervalMinutes: number;
        previous: string;
        next: string | null;
      };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "last_seating";
        service: string;
        openEnd: string;
        lastSeatingOffsetMinutes: number;
        lastSeating: string;
      };
    }
  | {
      code: "lead_time_violation";
      message: string;
      details: { leadTimeMinutes: number; earliest: { date: string; time: string } };
    }
  | {
      code: "beyond_booking_horizon";
      message: string;
      details: { maxAdvanceDays: number; latest: string };
    }
  | {
      code: "date_blocked";
      message: string;
      details: { from: string; to: string };
    }
  | {
      code: "party_size_too_small";
      message: string;
      details: { rule: "service_limit"; service: string; partySize: number; minPartySize: number };
    }
  | {
      code: "party_size_too_large";
      message: string;
      details: { rule: "service_limit"; service: string; partySize: number; maxPartySize: number };
    }
  | {
      code: "party_size_too_large";
      message: string;
      details: { partySize: number; largestParty: number; zone?: string };
    }
  | {
      code: "no_suitable_table";
      message: string;
      details: {
        partySize: number;
        tablesFree: number;
        tablesTotal: number;
        seatsFree: number;
        largestFreeTable: number;
        zone?: string;
      };
    };

export interface Explanation {
  date: string;
  time: string;
  partySize: number;
  zone?: string;
  available: boolean;
  reasons: Reason[];
  nearest: string[];
}

export type StatusTransition = "booked" | "seated" | "attended" | "no_show";

export type WriteErrorCode =
  | "slot_taken"
  | "invalid_transition"
  | "reservation_not_found"
  | "already_cancelled"
  | "invalid_request"
  | "party_size_too_large"
  | "party_size_too_small"
  | "no_suitable_table"
  | "table_required"
  | "table_unavailable"
  | "outside_hours"
  | "lead_time_violation"
  | "beyond_booking_horizon"
  | "date_blocked"
  | "guest_booking_limit"
  | "online_booking_limit"
  | "booking_declined"
  | "venue_not_found"
  | "venue_not_enabled"
  | "self_service_link_invalid"
  | "self_service_closed"
  | "reservation_changed";

/** `selfServiceToken` is set only by a public create: the new link, or null on a repeat for a booking no longer `booked`. */
export type WriteResult =
  | {
      ok: true;
      id: string;
      version: number;
      selfServiceToken?: string | null;
      /** Set by a modify: the date, time or party size is different now, which is what a guest is told about (C85). */
      guestDetailsChanged?: boolean;
    }
  /** `details` says which tables the layout on at that time does not offer, with `table_unavailable`. */
  | { ok: false; code: WriteErrorCode; details?: Record<string, unknown> };

export type CancelResult =
  | { ok: true; hash: string }
  | {
      ok: false;
      code:
        | "reservation_not_found"
        | "already_cancelled"
        | "invalid_request"
        | "venue_not_found"
        | "self_service_link_invalid"
        | "self_service_closed";
    };

export const ACTIVE_STATUSES = ["booked", "seated"];
const MODIFIABLE_STATUSES = [...ACTIVE_STATUSES, "attended"];
const ALLOWED_TRANSITIONS: Record<StatusTransition, string[]> = {
  // Staff may correct an accidental status change. A completed/cancelled booking is not reopened.
  booked: ["seated", "attended", "no_show"],
  seated: ["booked", "attended"],
  attended: ["seated"],
  no_show: ["booked"],
};

export class ReservationError extends Error {
  constructor(
    readonly code: WriteErrorCode,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export function isExclusionViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: string; constraint?: string; cause?: unknown };
  if (e.code === "23P01" || e.constraint === "table_allocations_no_overlap") {
    return true;
  }
  return isExclusionViolation(e.cause);
}

// A write that names its tables can still take a planned table between plan and insert. The database refuses it
// (23P01), so a planned write replans a bounded number of times before it reports the conflict.
const PLAN_ATTEMPTS = 3;

async function replanOnConflict<T>(planned: boolean, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!planned || attempt >= PLAN_ATTEMPTS || !isExclusionViolation(error)) throw error;
    }
  }
}

async function venueOf(db: Db, venueId: string) {
  return (
    await db.select().from(venues).where(eq(venues.id, venueId)).limit(1)
  )[0];
}

type VenueRow = typeof venues.$inferSelect;
type ServiceRow = typeof services.$inferSelect;

const stricterHorizon = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

/** The public horizon when neither the venue nor its online settings set one (ADR-0017, amendment of 2026-11-17). */
export const PUBLIC_DEFAULT_MAX_ADVANCE_DAYS = 365;

/**
 * The venue and services as the channel sees them. The public channel narrows
 * them with the online limits and turns the overbooking ceiling off, so every
 * reason function below applies the online rules without knowing about them.
 */
export function applyChannel(
  venue: VenueRow,
  serviceRows: ServiceRow[],
  channel: Channel,
): { venue: ChannelVenue; serviceRows: ServiceRow[] } {
  if (channel.kind === "staff") return { venue, serviceRows };
  const { rules } = channel;
  return {
    venue: {
      ...venue,
      overbookingCeiling: 0,
      refusePast: true,
      leadTimeMinutes: Math.max(venue.leadTimeMinutes, rules.leadTimeMinutes),
      maxAdvanceDays: stricterHorizon(venue.maxAdvanceDays, rules.maxAdvanceDays) ?? PUBLIC_DEFAULT_MAX_ADVANCE_DAYS,
    },
    serviceRows: serviceRows
      .filter((s) => rules.services === null || rules.services.includes(s.name))
      .map((s) => ({
        ...s,
        days: rules.weekdays === null ? s.days : s.days.filter((d) => rules.weekdays!.includes(d)),
        minPartySize: Math.max(s.minPartySize ?? 1, rules.minPartySize),
        maxPartySize: Math.min(s.maxPartySize ?? rules.maxPartySize, rules.maxPartySize),
      })),
  };
}

export interface SlotRequest {
  date: string;
  time: string;
  partySize: number;
  zone: string;
  walkIn: boolean;
  durationMinutes?: number;
}

function bookingWindow(venue: VenueRow, request: SlotRequest) {
  const minutes = request.durationMinutes ?? turnMinutes(venue.turnTimes, request.partySize);
  const startsAt = toTimestamp(request.date, request.time, venue.timezone);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60000) };
}

// The service that covers a local date and time. A service belongs to the weekday it
// opens on, so the part of an overnight service after midnight counts against the
// previous date's weekday. `ignoreDays` finds a service by time alone.
function serviceAt(
  serviceRows: ServiceRow[],
  date: string,
  time: string,
  ignoreDays = false,
): ServiceRow | null {
  const minute = toMinutes(time);
  for (const service of serviceRows) {
    const { start, end } = serviceWindow(service.openStart, service.openEnd);
    const m = normalizeMinute(minute, start);
    if (m < start || m >= end) continue;
    if (ignoreDays) return service;
    const openedOn = m === minute ? date : addDays(date, -1);
    if (service.days.includes(isoWeekday(openedOn))) return service;
  }
  return null;
}

function servesDate(service: ServiceRow, date: string): boolean {
  return service.days.includes(isoWeekday(date));
}

export function timeReasons(
  venue: ChannelVenue,
  serviceRows: ServiceRow[],
  request: SlotRequest,
  startsAt: Date,
  now: number,
): { service: ServiceRow | null; reasons: Reason[] } {
  const reasons: Reason[] = [];
  const service = serviceAt(serviceRows, request.date, request.time);
  const closedDay = service ? null : serviceAt(serviceRows, request.date, request.time, true);
  if (!service && closedDay) {
    reasons.push({
      code: "outside_hours",
      message: "The venue does not serve that weekday.",
      details: {
        rule: "weekday",
        date: request.date,
        weekday: isoWeekday(request.date),
        services: [...serviceRows]
          .filter((s) => serviceAt([s], request.date, request.time, true))
          .sort((a, b) => a.openStart.localeCompare(b.openStart))
          .map((s) => ({
            name: s.name,
            openStart: s.openStart,
            openEnd: s.openEnd,
            days: [...s.days].sort((a, b) => a - b),
          })),
      },
    });
  } else if (!service) {
    reasons.push({
      code: "outside_hours",
      message: "The time is outside every service.",
      details: {
        rule: "hours",
        services: [...serviceRows]
          .sort((a, b) => a.openStart.localeCompare(b.openStart))
          .map((s) => ({ name: s.name, openStart: s.openStart, openEnd: s.openEnd })),
      },
    });
  } else {
    const { start, end } = serviceWindow(service.openStart, service.openEnd);
    const minute = normalizeMinute(toMinutes(request.time), start);
    const interval = venue.slotIntervalMinutes;
    const lastSeating = end - venue.lastSeatingOffsetMinutes;
    if (!request.walkIn && (minute - start) % interval !== 0) {
      const previous = minute - ((minute - start) % interval);
      const next = previous + interval;
      reasons.push({
        code: "outside_hours",
        message: "The time is not on the slot grid.",
        details: {
          rule: "slot_grid",
          service: service.name,
          openStart: service.openStart,
          openEnd: service.openEnd,
          slotIntervalMinutes: interval,
          previous: toTime(previous % (24 * 60)),
          next: next < end && next <= lastSeating ? toTime(next % (24 * 60)) : null,
        },
      });
    }
    if (minute > lastSeating) {
      reasons.push({
        code: "outside_hours",
        message: "The time is after the last seating.",
        details: {
          rule: "last_seating",
          service: service.name,
          openEnd: service.openEnd,
          lastSeatingOffsetMinutes: venue.lastSeatingOffsetMinutes,
          lastSeating: toTime(lastSeating % (24 * 60)),
        },
      });
    }
  }
  const leadMs = venue.leadTimeMinutes * 60000;
  if (!request.walkIn && (venue.leadTimeMinutes > 0 || venue.refusePast) && startsAt.getTime() - now < leadMs) {
    const earliest = new Date(Math.ceil((now + leadMs) / 60000) * 60000);
    reasons.push({
      code: "lead_time_violation",
      message: "The time is within the lead time.",
      details: {
        leadTimeMinutes: venue.leadTimeMinutes,
        earliest: localDateTime(earliest, venue.timezone),
      },
    });
  }
  if (!request.walkIn && venue.maxAdvanceDays !== null) {
    const latest = addDays(localDateTime(new Date(now), venue.timezone).date, venue.maxAdvanceDays);
    if (request.date > latest) {
      reasons.push({
        code: "beyond_booking_horizon",
        message: "The date is further ahead than the venue takes bookings.",
        details: { maxAdvanceDays: venue.maxAdvanceDays, latest },
      });
    }
  }
  const blocked = request.walkIn ? undefined : blockedRange(venue.blockedDates, request.date);
  if (blocked) {
    reasons.push({
      code: "date_blocked",
      message: "The venue takes no bookings on that date.",
      details: { from: blocked.from, to: blocked.to },
    });
  }
  return { service, reasons };
}

export function serviceReasons(service: ServiceRow | null, request: SlotRequest): Reason[] {
  if (!service || request.walkIn) return [];
  const { partySize } = request;
  if (service.minPartySize !== null && partySize < service.minPartySize) {
    return [
      {
        code: "party_size_too_small",
        message: "The party is smaller than the service minimum.",
        details: { rule: "service_limit", service: service.name, partySize, minPartySize: service.minPartySize },
      },
    ];
  }
  if (service.maxPartySize !== null && partySize > service.maxPartySize) {
    return [
      {
        code: "party_size_too_large",
        message: "The party is larger than the service maximum.",
        details: { rule: "service_limit", service: service.name, partySize, maxPartySize: service.maxPartySize },
      },
    ];
  }
  return [];
}

async function tableReasons(
  exec: Db | DbTx,
  venue: VenueRow,
  startsAt: Date,
  endsAt: Date,
  partySize: number,
  zone: string,
  exceptId?: string,
): Promise<TableFit> {
  const layout = await loadLayoutRoom(exec, venue.id, venue.timezone, startsAt);
  const busy = await exec
    .selectDistinct({ tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(
      and(
        eq(tableAllocations.venueId, venue.id),
        eq(tableAllocations.active, true),
        lt(tableAllocations.startsAt, endsAt),
        gt(tableAllocations.endsAt, startsAt),
        exceptId ? ne(tableAllocations.reservationId, exceptId) : undefined,
      ),
    );
  const units = layout.unitsDuring(startsAt, endsAt).filter((unit) => !zone || unit.zone === zone);
  return fitTables(units, largestParty(layout, zone), new Set(busy.map((b) => b.tableId)), partySize, zone);
}

/**
 * The seats a party has at tables someone named, for its whole visit. Refuses tables that are gone, and those the
 * layout on at the time closes or offers only as part of a join (ADR-0032). The planner's lock keeps the layouts and
 * the tables as they are until the transaction ends.
 */
async function namedSeats(tx: DbTx, venue: VenueRow, tableIds: string[], startsAt: Date, endsAt: Date): Promise<number> {
  await lockPlanner(tx, venue.id);
  if (!(await tablesExist(tx, venue.id, tableIds))) throw new ReservationError("invalid_request");
  const layout = await loadLayoutRoom(tx, venue.id, venue.timezone, startsAt);
  const seats = layout.seatsDuring(tableIds, startsAt, endsAt);
  if (seats === null) {
    throw new ReservationError("table_unavailable", unavailableDetails(layout, layout.whyUnavailable(tableIds, startsAt, endsAt)));
  }
  return seats;
}

type TableFit = { ok: true; tableIds: string[] } | { ok: false; reason: Reason };

/** The seats of the room as it normally is. A layout that closes tables makes the room full sooner, not the restaurant smaller. */
const largestParty = (layout: LayoutRoom, zone: string) =>
  layout.unitsWith(NO_CHANGES).filter((unit) => !zone || unit.zone === zone).reduce((sum, unit) => sum + unit.seats, 0);

/** The tables a party gets out of `allTables`, the tables and joins its zone allows, while `busyIds` are held. */
function fitTables(allTables: Unit[], normally: number, busyIds: ReadonlySet<string>, partySize: number, zone: string): TableFit {
  const zoneDetail = zone ? { zone } : {};
  const totalCapacity = Math.max(normally, allTables.reduce((sum, t) => sum + t.seats, 0));
  if (partySize > totalCapacity) {
    return {
      ok: false,
      reason: {
        code: "party_size_too_large",
        message: "The party is larger than the bookable capacity.",
        details: { partySize, largestParty: totalCapacity, ...zoneDetail },
      },
    };
  }
  const free = allTables.filter((t) => !t.members.some((id) => busyIds.has(id)));
  const picked = pickTables(free, partySize);
  if (picked !== null) return { ok: true, tableIds: free.filter((t) => picked.includes(t.id)).flatMap((t) => t.members) };
  return {
    ok: false,
    reason: {
      code: "no_suitable_table",
      message: "No free table combination fits the party.",
      details: {
        partySize,
        tablesFree: free.length,
        tablesTotal: allTables.length,
        seatsFree: free.reduce((sum, t) => sum + t.seats, 0),
        largestFreeTable: free.reduce((max, t) => Math.max(max, t.seats), 0),
        ...zoneDetail,
      },
    },
  };
}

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
async function evaluateSlots(db: Db, venue: ChannelVenue, serviceRows: ServiceRow[], requests: SlotRequest[]): Promise<Reason[][]> {
  if (requests.length === 0) return [];
  const windows = requests.map((request) => bookingWindow(venue, request));
  const from = new Date(Math.min(...windows.map((window) => window.startsAt.getTime())));
  const until = new Date(Math.max(...windows.map((window) => window.endsAt.getTime())));
  const room = await loadRoom(db, venue, from, until);
  return requests.map((request) => reasonsIn(room, venue, serviceRows, request));
}

function unseatedBetween(exec: Db | DbTx, venueId: string, startsAt: Date, endsAt: Date, exceptId?: string) {
  return exec
    .select({ partySize: reservations.partySize, startsAt: reservations.startsAt, endsAt: reservations.endsAt })
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
        inArray(reservations.status, ACTIVE_STATUSES),
        lt(reservations.startsAt, endsAt),
        gt(reservations.endsAt, startsAt),
        notExists(
          exec
            .select({ one: tableAllocations.reservationId })
            .from(tableAllocations)
            .where(eq(tableAllocations.reservationId, reservations.id)),
        ),
        exceptId ? ne(reservations.id, exceptId) : undefined,
      ),
    );
}

export async function hasOverbookRoom(
  exec: Db | DbTx,
  venue: VenueRow,
  startsAt: Date,
  endsAt: Date,
  covers: number,
  opts: { lock?: boolean; exceptId?: string } = {},
): Promise<boolean> {
  if (covers > venue.overbookingCeiling) return false;
  if (opts.lock) {
    await exec.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`overbooking:${venue.id}`}, 0))`);
  }
  const unseated = await unseatedBetween(exec, venue.id, startsAt, endsAt, opts.exceptId);
  const used = unseated.reduce((sum, r) => sum + r.partySize, 0);
  return used + covers <= venue.overbookingCeiling;
}

function toReservation(
  row: typeof reservations.$inferSelect,
  timezone: string,
  tableIds: string[],
): Reservation {
  return {
    id: row.id,
    date: row.date,
    time: formatTime(row.startsAt, timezone),
    service: row.service,
    zone: row.zone,
    partySize: row.partySize,
    status: row.status,
    durationMinutes: Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000),
    version: row.version,
    bookedVia: row.bookedVia,
    basis: row.basis,
    ownerPrincipal: row.ownerPrincipal,
    guestName: row.guestName,
    guestContact: row.guestContact,
    guestId: row.guestId,
    consent: row.consent,
    consentRecordedAt: row.consentRecordedAt ? row.consentRecordedAt.toISOString() : null,
    rating: row.rating,
    ratingRecordedAt: row.ratingRecordedAt ? row.ratingRecordedAt.toISOString() : null,
    commentary: row.commentary,
    reconfirmation: row.reconfirmation,
    reconfirmationRecordedAt: row.reconfirmationRecordedAt ? row.reconfirmationRecordedAt.toISOString() : null,
    guestLocale: row.guestLocale,
    tableIds,
  };
}

async function withTables(
  db: Db,
  rows: (typeof reservations.$inferSelect)[],
  timezone: string,
): Promise<Reservation[]> {
  if (rows.length === 0) return [];
  const allocations = await db
    .select({ reservationId: tableAllocations.reservationId, tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(inArray(tableAllocations.reservationId, rows.map((r) => r.id)));
  const byReservation = new Map<string, string[]>();
  for (const a of allocations) {
    const held = byReservation.get(a.reservationId) ?? [];
    held.push(a.tableId);
    byReservation.set(a.reservationId, held);
  }
  return rows.map((r) => toReservation(r, timezone, (byReservation.get(r.id) ?? []).sort()));
}

// An erased booking answers a public replay like a malformed body: nothing of it comes back (C53).
async function isErased(tx: DbTx, venueId: string, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ erased: reservations.erased })
    .from(reservations)
    .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)));
  return row?.erased ?? true;
}

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const contactKeyOf = (venue: VenueRow, input: CreateReservationInput) =>
  input.guestContact != null ? normalizeContact(String(input.guestContact), venueCountry(venue)) : null;

/** The guest record of a new reservation, once the limits on one guest's bookings allow another. Null without a contact. */
export async function claimGuest(
  tx: DbTx,
  venue: VenueRow,
  input: CreateReservationInput,
  { startsAt, walkIn, openCap }: { startsAt: Date; walkIn: boolean; openCap: number | null },
): Promise<{ id: string } | null> {
  const contactKey = contactKeyOf(venue, input);
  if (!contactKey) return null;
  const cap = walkIn ? null : venue.maxActivePerGuestPerDay;
  // linkGuest also row-locks the guest, but only as a side effect. This lock keeps count-then-insert serial on its own.
  if (cap !== null) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`guest-day:${venue.id}:${contactKey.kind}:${contactKey.value}:${input.date}`}, 0))`,
    );
  }
  if (openCap !== null) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`online-open:${venue.id}:${contactKey.kind}:${contactKey.value}`}, 0))`,
    );
  }
  const guest = await linkGuest(tx, venue.id, contactKey, input.guestName ?? "", startsAt, input.ownerPrincipal ?? "");
  if (cap !== null) {
    const [{ held }] = await tx
      .select({ held: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venue.id),
          eq(reservations.guestId, guest.id),
          eq(reservations.date, input.date),
          inArray(reservations.status, ACTIVE_STATUSES),
        ),
      );
    if (held >= cap) throw new ReservationError("guest_booking_limit");
  }
  if (openCap !== null) {
    const [{ held }] = await tx
      .select({ held: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.venueId, venue.id),
          eq(reservations.guestId, guest.id),
          eq(reservations.bookedVia, "widget"),
          eq(reservations.status, "booked"),
          gt(reservations.startsAt, sql`now()`),
        ),
      );
    if (held >= openCap) throw new ReservationError("online_booking_limit");
  }
  return guest;
}

/** Writes a new reservation and the tables it holds. The caller has checked the time, the tables and the guest. */
export async function insertReservation(
  tx: DbTx,
  venue: VenueRow,
  input: CreateReservationInput,
  placed: { id: string; service: string; startsAt: Date; endsAt: Date; guestId: string | null; tableIds: string[]; walkIn: boolean },
): Promise<void> {
  const { id, startsAt, endsAt, tableIds } = placed;
  await tx.insert(reservations).values({
    id,
    venueId: venue.id,
    date: input.date,
    service: placed.service,
    zone: input.zone ?? "",
    startsAt,
    endsAt,
    partySize: input.partySize,
    status: input.initialStatus ?? "booked",
    version: 1,
    bookedVia: input.bookedVia ?? "",
    basis: input.basis ?? "",
    ownerPrincipal: input.ownerPrincipal ?? "",
    guestLocale: input.guestLocale ?? null,
    guestName: input.guestName ?? "",
    guestContact: input.guestContact ?? "",
    guestId: placed.guestId,
    ...consentColumns(input.consent ?? "unknown"),
    ...ratingColumns(input.rating ?? null),
    commentary: normalizeCommentary(input.commentary ?? ""),
    ...reconfirmationColumns(input.reconfirmation ?? "none"),
  });
  for (const tableId of tableIds) {
    await tx.insert(tableAllocations).values({ reservationId: id, venueId: venue.id, tableId, startsAt, endsAt });
  }
  // ADR-0018: last, after the allocations, so a closed, full or taken time fails as it would for anyone.
  const contactKey = contactKeyOf(venue, input);
  if (!placed.walkIn && contactKey && (await countBlocklistEntries(tx, venue.id, [contactKey])) > 0) {
    throw new ReservationError("booking_declined");
  }
}

export async function createReservation(
  db: Db,
  venueId: string,
  input: CreateReservationInput,
  key: string,
): Promise<WriteResult> {
  const storedVenue = await venueOf(db, venueId);
  if (!storedVenue) return { ok: false, code: "venue_not_found" };
  if (!isCalendarDate(input.date) || !TIME.test(input.time)) return { ok: false, code: "invalid_request" };
  const channel = input.channel ?? STAFF;
  const { venue, serviceRows } = applyChannel(
    storedVenue,
    await db.select().from(services).where(eq(services.venueId, venueId)),
    channel,
  );
  const openCap = channel.kind === "public" ? channel.rules.maxOpenBookingsPerContact : null;
  const zone = input.zone ?? "";
  const request: SlotRequest = {
    date: input.date,
    time: input.time,
    partySize: input.partySize,
    zone,
    walkIn: input.initialStatus === "seated",
    durationMinutes: input.durationMinutes,
  };
  const { startsAt, endsAt } = bookingWindow(venue, request);
  const { service, reasons } = timeReasons(venue, serviceRows, request, startsAt, Date.now());
  reasons.push(...serviceReasons(service, request));
  // A refusal binds a first attempt only. The key is looked up first, so a replay of a create that succeeded
  // returns the stored answer whatever the rules or the clock say now (C2, C58).
  let refusal: WriteErrorCode | null = reasons[0]?.code ?? (service ? null : "outside_hours");
  let refusalDetails: Record<string, unknown> | undefined;
  // ADR-0030: the venue's `enabled` switch decides whether a key may add a reservation. Staff and the venue's own
  // booking page, which has its own switch, are not held to it. It comes before the other refusals because no
  // change to the request gets past it.
  const byKey = input.origin?.channel === "api" || input.origin?.channel === "mcp";
  if (byKey && !storedVenue.enabled) refusal = "venue_not_enabled";
  const autoAssign = !input.tableIds || input.tableIds.length === 0;
  if (!refusal && !autoAssign) {
    // Explicit table ids must be distinct tables of this venue (venue isolation: another venue's id is unknown).
    // One read answers every check, so a table removed meanwhile is an unknown table and never a short one.
    const named = input.tableIds as string[];
    const layout = await loadLayoutRoom(db, venueId, venue.timezone, startsAt);
    const found = layout.book.tables.filter((t) => named.includes(t.id));
    const seats = layout.seatsDuring(named, startsAt, endsAt);
    if (new Set(named).size !== named.length || found.length !== named.length) {
      refusal = "invalid_request";
    } else if (seats === null) {
      refusal = "table_unavailable";
      refusalDetails = unavailableDetails(layout, layout.whyUnavailable(named, startsAt, endsAt));
    } else if (input.partySize > seats) {
      refusal = "party_size_too_large";
    } else if (zone !== "" && found.some((t) => t.zone !== zone)) {
      refusal = "invalid_request";
    }
  }
  const id = crypto.randomUUID();
  try {
    const result = await replanOnConflict(autoAssign, () => db.transaction(async (tx) => {
      const existing = await claimKey(tx, venueId, key);
      if (existing) {
        if (existing.kind !== "create") throw new ReservationError("invalid_request");
        if (channel.kind === "public" && (await isErased(tx, venueId, existing.reservationId))) {
          throw new ReservationError("invalid_request");
        }
        // Only a hash of the token is stored, so a public repeat cannot return the first token. It rotates.
        const link = channel.kind === "public" ? await rotateLink(tx, venueId, existing.reservationId) : undefined;
        return { id: existing.reservationId, version: existing.version, selfServiceToken: link && link.token };
      }
      if (refusal || !service) throw new ReservationError(refusal ?? "outside_hours", refusalDetails);
      const guest = await claimGuest(tx, venue, input, { startsAt, walkIn: request.walkIn, openCap });
      let tableIds = input.tableIds ?? [];
      // The check above ran outside the transaction. This one holds the room, so a table closed or removed since is refused.
      if (!autoAssign && (await namedSeats(tx, venue, tableIds, startsAt, endsAt)) < input.partySize) {
        throw new ReservationError("party_size_too_large");
      }
      if (autoAssign) {
        await lockPlanner(tx, venueId);
        const fit = await tableReasons(tx, venue, startsAt, endsAt, input.partySize, zone);
        if (fit.ok) {
          tableIds = fit.tableIds;
        } else if (
          channel.kind === "public" &&
          (fit.reason.code === "no_suitable_table" || (zone !== "" && fit.reason.code === "party_size_too_large"))
        ) {
          // In a zone the party may exceed the zone's seats: that is also a taken slot, and never carries a count (C66).
          throw new ReservationError("slot_taken");
        } else if (
          fit.reason.code === "no_suitable_table" &&
          !request.walkIn &&
          (await hasOverbookRoom(tx, venue, startsAt, endsAt, input.partySize, { lock: true }))
        ) {
          tableIds = [];
        } else {
          throw new ReservationError(fit.reason.code);
        }
      }
      await insertReservation(tx, venue, input, {
        id, service: service.name, startsAt, endsAt, guestId: guest?.id ?? null, tableIds, walkIn: request.walkIn,
      });
      const link = channel.kind === "public" ? await mintLink(tx, venueId, id, endsAt) : undefined;
      await tx.insert(idempotencyKeys).values({
        key,
        venueId,
        reservationId: id,
        kind: "create",
        version: 1,
      });
      await appendEvents(tx, venueId, [{ type: "created", reservationId: id, version: 1, origin: input.origin }]);
      return { id, version: 1, selfServiceToken: link?.token };
    }));
    return { ok: true, ...result };
  } catch (error) {
    if (isExclusionViolation(error)) return { ok: false, code: "slot_taken" };
    if (error instanceof ReservationError) return { ok: false, code: error.code, details: error.details };
    throw error;
  }
}

export async function walkIn(
  db: Db,
  venueId: string,
  input: WalkInInput,
  key: string,
): Promise<WriteResult> {
  const venue = await venueOf(db, venueId);
  if (!venue) return { ok: false, code: "venue_not_found" };
  const now = nowInTimezone(venue.timezone);
  return createReservation(
    db,
    venueId,
    {
      date: input.date ?? now.date,
      time: input.time ?? now.time,
      partySize: input.partySize,
      tableIds: input.tableIds,
      zone: input.zone,
      initialStatus: "seated",
      guestName: input.guestName,
      guestContact: input.guestContact,
      consent: input.consent,
      rating: input.rating,
      commentary: input.commentary,
      bookedVia: input.bookedVia,
      basis: input.basis,
      ownerPrincipal: input.ownerPrincipal,
      origin: input.origin,
    },
    key,
  );
}

type ReservationRow = typeof reservations.$inferSelect;

async function lockForGuest(tx: DbTx, venueId: string, id: string, linkId: string, cancelKey?: string) {
  await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
    .for("update");
  if (!(await linkWorks(tx, linkId, cancelKey))) throw new ReservationError("self_service_link_invalid");
}

function assertChangeable(current: ReservationRow, guest: SelfServiceWrite) {
  const changeableUntil = current.startsAt.getTime() - guest.cutoffMinutes * 60_000;
  if (current.status !== "booked" || Date.now() >= changeableUntil) throw new ReservationError("self_service_closed");
}

/**
 * The tables a guest's new party size needs: undefined when the tables held still seat it, otherwise a free
 * combination at the same time. The online party limits apply and the overbooking ceiling never does.
 */
async function guestTables(tx: DbTx, venueId: string, current: ReservationRow, partySize: number, rules: OnlineRules) {
  const venue = (await tx.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  const own = await tx
    .select()
    .from(services)
    .where(and(eq(services.venueId, venueId), eq(services.name, current.service)));
  const [service] = applyChannel(venue, own, { kind: "public", rules: { ...rules, services: null, weekdays: null } }).serviceRows;
  const min = service?.minPartySize ?? rules.minPartySize;
  const max = service?.maxPartySize ?? rules.maxPartySize;
  if (partySize < min) throw new ReservationError("party_size_too_small");
  if (partySize > max) throw new ReservationError("party_size_too_large");
  const held = await tx
    .select({ tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(eq(tableAllocations.reservationId, current.id));
  await lockPlanner(tx, venueId);
  const layout = await loadLayoutRoom(tx, venueId, venue.timezone, current.startsAt);
  if (held.length > 0 && heldSeats(layout, held.map((t) => t.tableId), current.startsAt, current.endsAt) >= partySize) return undefined;
  const fit = await tableReasons(tx, venue, current.startsAt, current.endsAt, partySize, current.zone, current.id);
  if (!fit.ok) throw new ReservationError("no_suitable_table");
  return fit.tableIds;
}

export async function modifyReservation(
  db: Db,
  venueId: string,
  id: string,
  input: ModifyReservationInput,
  key: string,
): Promise<WriteResult> {
  const guest = input.selfService;
  if (input.date !== undefined && !isCalendarDate(input.date)) return { ok: false, code: "invalid_request" };
  if (input.time !== undefined && !TIME.test(input.time)) return { ok: false, code: "invalid_request" };
  if (input.partySize !== undefined && (!Number.isInteger(input.partySize) || input.partySize < 1)) return { ok: false, code: "invalid_request" };
  if (input.guestName !== undefined && (typeof input.guestName !== "string" || input.guestName.trim().length > 200)) return { ok: false, code: "invalid_request" };
  // Guest self-service links cannot change a person's identity or move their booking.
  if (guest && (input.date !== undefined || input.time !== undefined || input.guestName !== undefined)) return { ok: false, code: "invalid_request" };
  try {
    const written = await replanOnConflict(guest !== undefined, () => db.transaction(async (tx) => {
      const existing = await claimKey(tx, venueId, key);
      if (guest) await lockForGuest(tx, venueId, id, guest.linkId);
      if (existing) {
        if (existing.kind !== "modify" || existing.reservationId !== id) {
          throw new ReservationError("invalid_request");
        }
        // What the first attempt changed is not stored, so a repeat goes by what it asked for. Emails are sent once per version.
        return {
          version: existing.version,
          guestDetailsChanged: input.date !== undefined || input.time !== undefined || input.partySize !== undefined,
        };
      }
      const current = (
        await tx
          .select()
          .from(reservations)
          .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
          .for("update")
          .limit(1)
      )[0];
      if (!current) throw new ReservationError("reservation_not_found");
      if (guest) {
        assertChangeable(current, guest);
        if (current.version !== guest.version) throw new ReservationError("reservation_changed");
      }
      if (!MODIFIABLE_STATUSES.includes(current.status)) {
        throw new ReservationError("invalid_transition");
      }

      const venue = (await tx.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
      const targetDate = input.date ?? current.date;
      const targetTime = input.time ?? formatTime(current.startsAt, venue.timezone);
      const scheduleChanged = targetDate !== current.date || targetTime !== formatTime(current.startsAt, venue.timezone);
      let nextService = current.service;
      let nextStartsAt = current.startsAt;
      let nextEndsAt = current.endsAt;
      if (scheduleChanged) {
        if (!ACTIVE_STATUSES.includes(current.status)) throw new ReservationError("invalid_transition");
        const slot: SlotRequest = {
          date: targetDate, time: targetTime,
          partySize: input.partySize ?? current.partySize,
          zone: current.zone, walkIn: false,
        };
        nextStartsAt = toTimestamp(targetDate, targetTime, venue.timezone);
        nextEndsAt = new Date(nextStartsAt.getTime() + (current.endsAt.getTime() - current.startsAt.getTime()));
        const serviceRows = await tx.select().from(services).where(eq(services.venueId, venueId));
        const { service, reasons } = timeReasons(venue, serviceRows, slot, nextStartsAt, Date.now());
        reasons.push(...serviceReasons(service, slot));
        if (!service || reasons.length) throw new ReservationError(reasons[0]?.code ?? "outside_hours");
        nextService = service.name;
      }
      const nameChanged = input.guestName !== undefined && input.guestName.trim() !== current.guestName;
      const partyChanged =
        input.partySize !== undefined && input.partySize !== current.partySize;
      const tableIds =
        guest && partyChanged ? await guestTables(tx, venueId, current, input.partySize!, guest.rules) : input.tableIds;
      let tablesChanged = false;
      if (tableIds !== undefined) {
        // Before the rows of the tables, the order every writer that takes both follows.
        await lockPlanner(tx, venueId);
        // Explicit table ids must be distinct tables of this venue (venue isolation: another venue's id is unknown).
        if (new Set(tableIds).size !== tableIds.length || !(await tablesExist(tx, venueId, tableIds))) {
          throw new ReservationError("invalid_request");
        }
        const currentTables = await tx
          .select({ tableId: tableAllocations.tableId })
          .from(tableAllocations)
          .where(eq(tableAllocations.reservationId, id));
        const currentIds = currentTables.map((t) => t.tableId).sort();
        const nextIds = [...tableIds].sort();
        tablesChanged =
          currentIds.length !== nextIds.length ||
          currentIds.some((v, i) => v !== nextIds[i]);
      }

      if (
        (partyChanged || tablesChanged || scheduleChanged) &&
        !ACTIVE_STATUSES.includes(current.status)
      ) {
        throw new ReservationError("invalid_transition");
      }

      const grows = partyChanged && input.partySize! > current.partySize;
      if (tablesChanged && current.status === "seated" && tableIds!.length === 0) {
        throw new ReservationError("table_required");
      }

      if (tablesChanged || grows || scheduleChanged) {
        const assigned =
          tableIds !== undefined
            ? tableIds
            : (await tx.select({ tableId: tableAllocations.tableId })
                .from(tableAllocations).where(eq(tableAllocations.reservationId, id)))
                .map((a) => a.tableId);
        if (assigned.length > 0) {
          // A move in time or a larger party keeps the tables it has, so they must still be there (ADR-0030).
          await lockPlanner(tx, venueId);
          if (tableIds === undefined && !(await tablesExist(tx, venueId, assigned))) {
            throw new ReservationError("table_required");
          }
          // A party that already sits stays at its tables, whatever the layout (ADR-0032). So does one whose guest
          // changes it: it keeps them as long as they seat it, and no guest is told about layouts.
          const keepsTables = !tablesChanged && (current.status === "seated" || guest !== undefined);
          const seats = keepsTables
            ? heldSeats(await loadLayoutRoom(tx, venueId, venue.timezone, nextStartsAt), assigned, nextStartsAt, nextEndsAt)
            : await namedSeats(tx, venue, assigned, nextStartsAt, nextEndsAt);
          if (seats < (input.partySize ?? current.partySize)) throw new ReservationError("party_size_too_large");
        } else if (
          !(await hasOverbookRoom(tx, venue, nextStartsAt, nextEndsAt, input.partySize ?? current.partySize, {
            lock: true,
            exceptId: id,
          }))
        ) {
          throw new ReservationError("no_suitable_table");
        }
      }

      const consentChanged =
        input.consent !== undefined && input.consent !== current.consent;
      const ratingChanged =
        input.rating !== undefined && input.rating !== current.rating;
      const commentary = input.commentary === undefined ? undefined : normalizeCommentary(input.commentary);
      const commentaryChanged = commentary !== undefined && commentary !== current.commentary;
      const reconfirmationChanged =
        input.reconfirmation !== undefined && input.reconfirmation !== current.reconfirmation;
      if ((nameChanged || consentChanged || ratingChanged || commentaryChanged || reconfirmationChanged) && current.erased) {
        throw new ReservationError("invalid_request");
      }
      if (reconfirmationChanged && current.status !== "booked") {
        throw new ReservationError("invalid_transition");
      }

      if (
        !partyChanged &&
        !tablesChanged &&
        !scheduleChanged &&
        !nameChanged &&
        !consentChanged &&
        !ratingChanged &&
        !commentaryChanged &&
        !reconfirmationChanged
      ) {
        return { version: current.version, guestDetailsChanged: false };
      }

      const nextVersion = current.version + 1;
      await tx
        .update(reservations)
        .set({
          version: nextVersion,
          ...(partyChanged ? { partySize: input.partySize! } : {}),
          ...(nameChanged ? { guestName: input.guestName!.trim() } : {}),
          ...(scheduleChanged ? {
            date: targetDate, service: nextService, startsAt: nextStartsAt, endsAt: nextEndsAt,
          } : {}),
          ...(consentChanged ? consentColumns(input.consent!) : {}),
          ...(ratingChanged ? ratingColumns(input.rating!) : {}),
          ...(commentaryChanged ? { commentary } : {}),
          ...(reconfirmationChanged ? reconfirmationColumns(input.reconfirmation!) : {}),
        })
        .where(eq(reservations.id, id));
      if (tablesChanged) {
        await tx.delete(tableAllocations).where(eq(tableAllocations.reservationId, id));
        for (const tableId of tableIds!) {
          await tx.insert(tableAllocations).values({
            reservationId: id, venueId, tableId,
            startsAt: nextStartsAt, endsAt: nextEndsAt,
          });
        }
      } else if (scheduleChanged) {
        await tx.update(tableAllocations)
          .set({ startsAt: nextStartsAt, endsAt: nextEndsAt })
          .where(eq(tableAllocations.reservationId, id));
      }
      await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "modify", version: nextVersion });
      await appendEvents(tx, venueId, [{ type: "modified", reservationId: id, version: nextVersion, origin: input.origin }]);
      return { version: nextVersion, guestDetailsChanged: partyChanged || scheduleChanged };
    }));
    return { ok: true, id, ...written };
  } catch (error) {
    // A guest's party never uses the ceiling, so a table taken by a concurrent write leaves no fitting table.
    if (isExclusionViolation(error)) return { ok: false, code: guest ? "no_suitable_table" : "slot_taken" };
    if (error instanceof ReservationError) return { ok: false, code: error.code, details: error.details };
    throw error;
  }
}

/** A guest cancel (`guest`) also revokes the link in the same transaction and mints none (ADR-0017, Q3). */
export async function cancelReservation(
  db: Db,
  venueId: string,
  id: string,
  key: string,
  origin: Origin | null,
  guest?: SelfServiceWrite,
): Promise<CancelResult> {
  const hash = await sha256Hex(id);
  try {
    await db.transaction(async (tx) => {
      const existing = await claimKey(tx, venueId, key);
      if (guest) await lockForGuest(tx, venueId, id, guest.linkId, key);
      if (existing) {
        if (existing.kind !== "cancel" || existing.reservationId !== id) {
          throw new ReservationError("invalid_request");
        }
        return;
      }
      const current = (
        await tx
          .select()
          .from(reservations)
          .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
          .for("update")
          .limit(1)
      )[0];
      if (!current) throw new ReservationError("reservation_not_found");
      if (guest) assertChangeable(current, guest);
      if (current.status === "cancelled") throw new ReservationError("already_cancelled");
      const nextVersion = current.version + 1;
      await tx.update(reservations).set({ status: "cancelled", version: nextVersion }).where(eq(reservations.id, id));
      await tx.delete(tableAllocations).where(eq(tableAllocations.reservationId, id));
      // Erasure already wrote this reservation's tombstone, with the same hash.
      await tx.insert(tombstones).values({ reservationId: id, venueId, hash }).onConflictDoNothing();
      await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "cancel", version: nextVersion });
      if (guest && !(await revokeForCancel(tx, guest.linkId, key))) {
        throw new ReservationError("self_service_link_invalid");
      }
      await appendEvents(tx, venueId, [{ type: "cancelled", reservationId: id, version: nextVersion, origin }]);
    });
    return { ok: true, hash };
  } catch (error) {
    if (error instanceof ReservationError) {
      return { ok: false, code: error.code as Extract<CancelResult, { ok: false }>["code"] };
    }
    throw error;
  }
}

export async function setStatus(
  db: Db,
  venueId: string,
  id: string,
  status: StatusTransition,
  key: string,
  origin: Origin | null,
): Promise<WriteResult> {
  try {
    const version = await db.transaction(async (tx) => {
      const existing = await claimKey(tx, venueId, key);
      if (existing) {
        if (existing.kind !== "status" || existing.reservationId !== id) {
          throw new ReservationError("invalid_request");
        }
        return existing.version;
      }
      const current = (
        await tx
          .select()
          .from(reservations)
          .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
          .for("update")
          .limit(1)
      )[0];
      if (!current) throw new ReservationError("reservation_not_found");
      const allowed = ALLOWED_TRANSITIONS[status];
      if (!allowed || !allowed.includes(current.status)) {
        throw new ReservationError("invalid_transition");
      }
      if (status === "seated" && current.status === "booked") {
        const held = await tx
          .select({ tableId: tableAllocations.tableId })
          .from(tableAllocations)
          .where(and(eq(tableAllocations.reservationId, id), eq(tableAllocations.active, true)));
        // A table that was removed is not a table to sit at (ADR-0030).
        if (held.length === 0 || !(await tablesExist(tx, venueId, held.map((h) => h.tableId)))) {
          throw new ReservationError("table_required");
        }
      }
      const nextVersion = current.version + 1;
      // Reopening a no-show or completed seating must reclaim its table atomically.
      // PostgreSQL's exclusion constraint rejects the restoration if another party now holds it.
      if (ACTIVE_STATUSES.includes(status) && !ACTIVE_STATUSES.includes(current.status)) {
        const held = await tx.select({ tableId: tableAllocations.tableId })
          .from(tableAllocations).where(eq(tableAllocations.reservationId, id));
        if (held.length === 0 || !(await tablesExist(tx, venueId, held.map((h) => h.tableId)))) {
          throw new ReservationError("table_required");
        }
        await tx.update(tableAllocations).set({ active: true }).where(eq(tableAllocations.reservationId, id));
      }
      await tx.update(reservations).set({ status, version: nextVersion }).where(eq(reservations.id, id));
      if (!ACTIVE_STATUSES.includes(status)) {
        await tx.update(tableAllocations).set({ active: false }).where(eq(tableAllocations.reservationId, id));
      }
      await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "status", version: nextVersion });
      await appendEvents(tx, venueId, [{ type: status, reservationId: id, version: nextVersion, origin }]);
      return nextVersion;
    });
    return { ok: true, id, version };
  } catch (error) {
    if (isExclusionViolation(error)) return { ok: false, code: "slot_taken" };
    if (error instanceof ReservationError) return { ok: false, code: error.code, details: error.details };
    throw error;
  }
}

export async function getReservation(db: Db, venueId: string, id: string): Promise<Reservation | null> {
  const venue = await venueOf(db, venueId);
  if (!venue) return null;
  const row = (
    await db.select().from(reservations).where(and(eq(reservations.id, id), eq(reservations.venueId, venueId))).limit(1)
  )[0];
  if (!row) return null;
  return (await withTables(db, [row], venue.timezone))[0];
}

export async function listByDate(db: Db, venueId: string, date: string): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const rows = await db
    .select()
    .from(reservations)
    .where(and(eq(reservations.venueId, venueId), eq(reservations.date, date)))
    .orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}

export async function listByPrincipal(
  db: Db,
  venueId: string,
  principal: string,
): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const rows = await db
    .select()
    .from(reservations)
    .where(
      and(eq(reservations.venueId, venueId), eq(reservations.ownerPrincipal, principal)),
    )
    .orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}

export async function searchReservations(
  db: Db,
  venueId: string,
  dateStart: string,
  dateEnd: string,
  statuses?: string[],
): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const conditions = [
    eq(reservations.venueId, venueId),
    gte(reservations.date, dateStart),
    lt(reservations.date, dateEnd),
  ];
  if (statuses && statuses.length > 0) {
    conditions.push(inArray(reservations.status, statuses));
  }
  const rows = await db.select().from(reservations).where(and(...conditions)).orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}

export async function getEvents(db: Db, venueId: string, afterId: number, limit: number) {
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.venueId, venueId), gt(events.id, afterId)))
    .orderBy(events.id)
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    reservationId: r.reservationId,
    version: r.version,
    tombstoneHash: r.tombstoneHash ?? undefined,
    occurredAt: r.occurredAt.toISOString(),
  }));
}

export async function getEventsWatermark(db: Db, venueId: string): Promise<number> {
  const venue = await venueOf(db, venueId);
  return venue?.eventsWatermark ?? 0;
}

export async function pruneEvents(db: Db, venueId: string, cutoff: Date): Promise<void> {
  const pruned = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.venueId, venueId), lt(events.occurredAt, cutoff)));
  if (pruned.length === 0) return;
  const maxId = Math.max(...pruned.map((e) => e.id));
  await db
    .delete(events)
    .where(and(eq(events.venueId, venueId), lt(events.occurredAt, cutoff)));
  await db
    .update(venues)
    .set({ eventsWatermark: maxId })
    .where(eq(venues.id, venueId));
}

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

/** Availability for an entire party's seating interval, not just its arrival instant. */
export async function getTableAvailability(
  db: Db,
  venueId: string,
  date: string,
  time: string,
  partySize: number,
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

/** What a table is doing at the instant the floor plan shows. */
export type FloorTableState = "free" | "reserved" | "seated";

export interface FloorTableParty {
  reservationId: string;
  partySize: number;
  guestName: string;
  /** Venue-local start of the party's table time, HH:MM. */
  time: string;
}

export interface FloorTable {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
  posX: number;
  posY: number;
  rotation: number;
  /** A party holds the table at this instant, whether it has arrived (`seated`) or not yet (`reserved`). */
  occupied: boolean;
  state: FloorTableState;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  /** Venue-local start and end of the shown party's table time, HH:MM. */
  time?: string;
  until?: string;
  /** Live view only: the seated party has stayed past the end of its table time. */
  overdue?: boolean;
  /** The next party that holds this table later the same day, or that is waiting for it now. */
  next?: FloorTableParty;
  /** The layout on at this instant does not offer the table (ADR-0032). */
  closed?: true;
  /** It is one table with others now, with these seats. */
  joined?: { tables: string[]; seats: number };
  /** An extra table, which only a layout puts out. */
  layoutOnly?: true;
}

/** A party seated early or staying late is still at its table. Past this, a forgotten "seated" stops showing. */
const SEATED_OUTSIDE_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * The room at one instant. With no date and time it is the live room: the venue's clock, and a seated party stays on
 * its table until staff end the visit, even before or after its booked table time. With a date and time it is a
 * planning snapshot of the bookings alone.
 */
export async function getFloorPlan(
  db: Db,
  venueId: string,
  date?: string,
  time?: string,
  opts: { live?: boolean; now?: Date } = {},
): Promise<FloorTable[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const live = opts.live ?? (date === undefined && time === undefined);
  const now = localDateTime(opts.now ?? new Date(), venue.timezone);
  const pointDate = date ?? now.date;
  const point = toTimestamp(pointDate, time ?? now.time, venue.timezone);
  const dayEnd = toTimestamp(addDays(pointDate, 1), "00:00", venue.timezone);
  const from = new Date(point.getTime() - SEATED_OUTSIDE_WINDOW_MS);
  const [allTables, layout, held] = await Promise.all([
    db.select().from(tables).where(eq(tables.venueId, venueId)).orderBy(tables.name),
    loadLayoutRoom(db, venueId, venue.timezone, point),
    db
      .select({
        tableId: tableAllocations.tableId,
        startsAt: tableAllocations.startsAt,
        endsAt: tableAllocations.endsAt,
        reservationId: tableAllocations.reservationId,
        status: reservations.status,
        partySize: reservations.partySize,
        guestName: reservations.guestName,
      })
      .from(tableAllocations)
      .innerJoin(reservations, eq(tableAllocations.reservationId, reservations.id))
      .where(
        and(
          eq(tableAllocations.venueId, venueId),
          eq(tableAllocations.active, true),
          gt(tableAllocations.endsAt, from),
          lt(tableAllocations.startsAt, dayEnd),
        ),
      )
      .orderBy(tableAllocations.startsAt),
  ]);
  type Held = (typeof held)[number];
  const byTable = new Map<string, Held[]>();
  for (const row of held) {
    const list = byTable.get(row.tableId);
    if (list) list.push(row);
    else byTable.set(row.tableId, [row]);
  }
  const party = (row: Held): FloorTableParty => ({
    reservationId: row.reservationId,
    partySize: row.partySize,
    guestName: row.guestName,
    time: formatTime(row.startsAt, venue.timezone),
  });
  const { changes } = layout.at(point);
  const units = new Map(layout.unitsWith(changes).flatMap((unit) => unit.members.map((id) => [id, unit] as const)));
  const places = new Map(changes.moved.map((place) => [place.id, place]));
  return allTables.filter((t) => !t.layoutOnly || units.has(t.id) || byTable.has(t.id)).map((t) => {
    const rows = byTable.get(t.id) ?? [];
    const unit = units.get(t.id);
    const place = places.get(t.id);
    const current = rows.find((row) => row.startsAt <= point && row.endsAt > point);
    // The latest seated party outside its own table time: it stayed late, or sat down early.
    const lingering = live
      ? rows.filter((row) => row.status === "seated" && row !== current).at(-1)
      : undefined;
    const shown = current?.status === "seated" ? current : (lingering ?? current);
    const upcoming = rows.find((row) => row !== shown && row.endsAt > point);
    const base = {
      id: t.id,
      name: t.name,
      seats: t.seats,
      zone: t.zone,
      shape: t.shape,
      posX: place?.x ?? t.posX,
      posY: place?.y ?? t.posY,
      rotation: place?.rotation ?? t.rotation,
      ...(unit ? {} : { closed: true as const }),
      ...(unit && unit.members.length > 1 ? { joined: { tables: unit.members, seats: unit.seats } } : {}),
      ...(t.layoutOnly ? { layoutOnly: true as const } : {}),
    };
    if (!shown) {
      return { ...base, occupied: false, state: "free" as const, next: upcoming ? party(upcoming) : undefined };
    }
    return {
      ...base,
      occupied: true,
      state: shown.status === "seated" ? ("seated" as const) : ("reserved" as const),
      reservationId: shown.reservationId,
      partySize: shown.partySize,
      guestName: shown.guestName,
      time: formatTime(shown.startsAt, venue.timezone),
      until: formatTime(shown.endsAt, venue.timezone),
      overdue: shown.status === "seated" && shown.endsAt <= point ? true : undefined,
      next: upcoming ? party(upcoming) : undefined,
    };
  });
}

export interface PacingSlot {
  time: string;
  capacity: number;
  covers: number;
}

export interface PacingService {
  service: string;
  slots: PacingSlot[];
}

export async function getPacing(
  db: Db,
  venueId: string,
  date: string,
): Promise<PacingService[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const servicesRows = await db
    .select()
    .from(services)
    .where(eq(services.venueId, venueId));
  const layout = await loadLayoutRoom(db, venueId, venue.timezone, toTimestamp(date, "00:00", venue.timezone));
  const capacityAt = (point: Date) => layout.unitsWith(layout.at(point).changes).reduce((sum, unit) => sum + unit.seats, 0);
  const activeReservations = await db
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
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

interface GridSlot {
  date: string;
  time: string;
  available: boolean;
  /** The codes of the reasons that rule the slot out. Internal: no answer carries them. */
  codes: string[];
}

async function gridAvailability(
  db: Db,
  venue: ChannelVenue,
  serviceRows: ServiceRow[],
  date: string,
  partySize: number,
  zone: string,
): Promise<Record<string, GridSlot[]>> {
  const starts = serviceRows
    .filter((service) => servesDate(service, date))
    .map((service) => {
      const { start, end } = serviceWindow(service.openStart, service.openEnd);
      const requests: SlotRequest[] = [];
      for (let m = start; m < end; m += venue.slotIntervalMinutes) {
        requests.push({ date: addDays(date, Math.floor(m / (24 * 60))), time: toTime(m % (24 * 60)), partySize, zone, walkIn: false });
      }
      return { service, requests };
    });
  const judged = await evaluateSlots(db, venue, serviceRows, starts.flatMap(({ requests }) => requests));
  const result: Record<string, GridSlot[]> = {};
  let next = 0;
  for (const { service, requests } of starts) {
    result[service.name] = requests.flatMap((request) => {
      const reasons = judged[next++]!;
      if (reasons.some((r) => r.code === "outside_hours")) return [];
      return [{ date: request.date, time: request.time, available: reasons.length === 0, codes: reasons.map((r) => r.code) }];
    });
  }
  return result;
}

export async function getAvailability(db: Db, venueId: string, date: string, partySize: number): Promise<Record<string, AvailabilitySlot[]>> {
  const venue = await venueOf(db, venueId);
  if (!venue) return {};
  const serviceRows = await db.select().from(services).where(eq(services.venueId, venueId));
  const grid = await gridAvailability(db, venue, serviceRows, date, partySize, "");
  const result: Record<string, AvailabilitySlot[]> = {};
  for (const [name, slots] of Object.entries(grid)) {
    result[name] = slots.map((s) => ({ time: s.time, available: s.available, type: "free" }));
  }
  return result;
}

export type PublicEmptyReason = "past_date" | "beyond_horizon";

type PublicChannelView = { venue: ChannelVenue; serviceRows: ServiceRow[] };

// The one availability computation of the public channel, shared by `publicTimes` and `publicDays`.
async function publicDayGrid(
  db: Db,
  view: PublicChannelView,
  date: string,
  partySize: number,
): Promise<{ times: string[]; reason: PublicEmptyReason | null; slots: GridSlot[] }> {
  const { venue, serviceRows } = view;
  const grid = await gridAvailability(db, venue, serviceRows, date, partySize, "");
  const slots = Object.values(grid)
    .flat()
    .filter((s) => s.date === date);
  const sorted = [...new Set(slots.filter((s) => s.available).map((s) => s.time))].sort();
  if (sorted.length > 0) return { times: sorted, reason: null, slots };
  const today = localDateTime(new Date(), venue.timezone).date;
  if (date < today) return { times: sorted, reason: "past_date", slots };
  if (venue.maxAdvanceDays !== null && date > addDays(today, venue.maxAdvanceDays)) {
    return { times: sorted, reason: "beyond_horizon", slots };
  }
  return { times: sorted, reason: null, slots };
}

async function publicView(db: Db, venueId: string, rules: OnlineRules): Promise<PublicChannelView | null> {
  const stored = await venueOf(db, venueId);
  if (!stored) return null;
  return applyChannel(stored, await db.select().from(services).where(eq(services.venueId, venueId)), {
    kind: "public",
    rules,
  });
}

/**
 * The local times a public create would accept now for this date and party, ascending, each once. When there are
 * none, `reason` says so for a date already gone or past the horizon; any other empty answer has `reason: null`.
 */
export async function publicTimes(
  db: Db,
  venueId: string,
  date: string,
  partySize: number,
  rules: OnlineRules,
  extras?: PublicSlotOptions,
): Promise<{ times: string[]; reason: PublicEmptyReason | null; slots?: PublicSlot[] }> {
  const view = await publicView(db, venueId, rules);
  if (!view) return { times: [], reason: null, ...(extras ? { slots: [] } : {}) };
  const { times, reason, slots } = await publicDayGrid(db, view, date, partySize);
  if (!extras) return { times, reason };
  const detailed = await publicSlots(db, view, date, partySize, slots, extras);
  return { times: detailed.map((s) => s.time), reason, slots: detailed };
}

export interface PublicSlotOptions {
  /** The effective public zones (C66), in order. Empty when the slots carry no zones. */
  zones: string[];
  /** Keeps only the slots whose `zones` hold it. Must be one of `zones`. */
  zone?: string;
  showServiceNames: boolean;
}

export interface PublicSlot {
  time: string;
  zones?: string[];
  service?: string;
}

/**
 * The slots of C66 for the times `publicDayGrid` found free. A zone holds a time when the same rules, run with that
 * zone, accept it (`reasonsIn`, as a create in the zone does). A time free for no table
 * at all is never evaluated again, since a table of a zone is a table.
 */
async function publicSlots(
  db: Db,
  view: PublicChannelView,
  date: string,
  partySize: number,
  grid: GridSlot[],
  { zones, zone, showServiceNames }: PublicSlotOptions,
): Promise<PublicSlot[]> {
  const times = [...new Set(grid.filter((s) => s.available).map((s) => s.time))].sort();
  const asked = zones.flatMap((z) => times.map((time) => ({ date, time, partySize, zone: z, walkIn: false })));
  const judged = await evaluateSlots(db, view.venue, view.serviceRows, asked);
  const freeIn = new Map(zones.map((z) => [z, new Set(asked.filter((request, i) => request.zone === z && judged[i]!.length === 0).map(({ time }) => time))]));
  const slots: PublicSlot[] = [];
  for (const time of times) {
    const slot: PublicSlot = { time };
    if (zones.length > 0) slot.zones = zones.filter((z) => freeIn.get(z)!.has(time));
    if (showServiceNames) slot.service = serviceAt(view.serviceRows, date, time)?.name ?? "";
    if (zone !== undefined && !slot.zones?.includes(zone)) continue;
    slots.push(slot);
  }
  return slots;
}

export type PublicDayStatus = "available" | "full" | "closed" | "outside_window";

// A start that no table decides: the date is blocked, or the start is past or inside the lead time.
const DATE_OR_CLOCK_CODES = new Set(["date_blocked", "lead_time_violation"]);

/**
 * The status of each date for a party (ADR-0021, C63): the first of available, outside_window, closed and full.
 * It runs the same grid as `publicTimes` per date and maps its result. A served date is `closed` when it has no
 * slot, or when every slot is ruled out by the date being blocked or by the clock (past or inside the lead
 * time); it is `full` when some start is left to the clock and the tables, limits or capacity refuse them all.
 */
export async function publicDays(
  db: Db,
  venueId: string,
  dates: string[],
  partySize: number,
  rules: OnlineRules,
): Promise<{ date: string; status: PublicDayStatus; firstTime: string | null }[]> {
  const view = await publicView(db, venueId, rules);
  // The dates are independent reads, so they run together: a strip is one round of grids, not twelve in a row.
  return Promise.all(
    dates.map(async (date): Promise<{ date: string; status: PublicDayStatus; firstTime: string | null }> => {
      if (!view) return { date, status: "closed", firstTime: null };
      const { times, reason, slots } = await publicDayGrid(db, view, date, partySize);
      if (times.length > 0) return { date, status: "available", firstTime: times[0]! };
      if (reason !== null) return { date, status: "outside_window", firstTime: null };
      if (slots.every((s) => s.codes.some((code) => DATE_OR_CLOCK_CODES.has(code)))) {
        return { date, status: "closed", firstTime: null };
      }
      return { date, status: "full", firstTime: null };
    }),
  );
}

export async function explainSlot(
  db: Db,
  venueId: string,
  query: { date: string; time: string; partySize: number; zone?: string },
): Promise<Explanation | null> {
  const venue = await venueOf(db, venueId);
  if (!venue) return null;
  const serviceRows = await db.select().from(services).where(eq(services.venueId, venueId));
  const zone = query.zone ?? "";
  const [reasons = []] = await evaluateSlots(db, venue, serviceRows, [
    { date: query.date, time: query.time, partySize: query.partySize, zone, walkIn: false },
  ]);
  const nearest: string[] = [];
  if (reasons.length > 0) {
    const grid = await gridAvailability(db, venue, serviceRows, query.date, query.partySize, zone);
    const asked = toMinutes(query.time);
    const times = new Set(
      Object.values(grid)
        .flat()
        .filter((s) => s.available && s.date === query.date)
        .map((s) => s.time),
    );
    const byDistance = [...times].sort(
      (a, b) => Math.abs(toMinutes(a) - asked) - Math.abs(toMinutes(b) - asked) || a.localeCompare(b),
    );
    nearest.push(...byDistance.slice(0, 3));
  }
  return {
    date: query.date,
    time: query.time,
    partySize: query.partySize,
    ...(zone ? { zone } : {}),
    available: reasons.length === 0,
    reasons,
    nearest,
  };
}

function slotTimestamp(date: string, minutes: number, timezone: string): Date {
  const day = Math.floor(minutes / (24 * 60));
  const minuteOfDay = minutes % (24 * 60);
  const ts = toTimestamp(date, toTime(minuteOfDay), timezone);
  return new Date(ts.getTime() + day * 86400000);
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
