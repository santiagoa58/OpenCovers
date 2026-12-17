import { blockedRange } from "./booking-policy";
import type { ChannelVenue, Reason, ServiceRow, SlotRequest, VenueRow } from "./reservation-types";
import {
  addDays,
  isoWeekday,
  localDateTime,
  normalizeMinute,
  serviceWindow,
  toMinutes,
  toTime,
  toTimestamp,
} from "./time";
import { turnMinutes } from "./turn-times";

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const DAY_MINUTES = 24 * 60;

export function bookingWindow(venue: VenueRow, request: SlotRequest) {
  const minutes = request.durationMinutes ?? turnMinutes(venue.turnTimes, request.partySize);
  const startsAt = toTimestamp(request.date, request.time, venue.timezone);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60000) };
}

// The service that covers a local date and time. A service belongs to the weekday it
// opens on, so the part of an overnight service after midnight counts against the
// previous date's weekday. `ignoreDays` finds a service by time alone.
// Where hours overlap (an event's hours across Dinner), the shorter ones own the time, the earlier-opening on a tie:
// each time of a day then belongs to one service, in the time lists and in the agenda alike.
export function serviceAt(
  serviceRows: ServiceRow[],
  date: string,
  time: string,
  ignoreDays = false,
): ServiceRow | null {
  const minute = toMinutes(time);
  let owner: { service: ServiceRow; length: number } | null = null;
  for (const service of serviceRows) {
    const { start, end } = serviceWindow(service.openStart, service.openEnd);
    const m = normalizeMinute(minute, start);
    if (m < start || m >= end) continue;
    const openedOn = m === minute ? date : addDays(date, -1);
    if (!ignoreDays && !service.days.includes(isoWeekday(openedOn))) continue;
    const length = end - start;
    const better = !owner || length < owner.length || (length === owner.length && service.openStart < owner.service.openStart);
    if (better) owner = { service, length };
  }
  return owner?.service ?? null;
}

export function servesDate(service: ServiceRow, date: string): boolean {
  return service.days.includes(isoWeekday(date));
}

const byOpening = (serviceRows: ServiceRow[]) => [...serviceRows].sort((a, b) => a.openStart.localeCompare(b.openStart));

/** The time falls in a service, but not on a weekday the service runs. */
function closedWeekdayReason(serviceRows: ServiceRow[], request: SlotRequest): Reason {
  return {
    code: "outside_hours",
    message: "The venue does not serve that weekday.",
    details: {
      rule: "weekday",
      date: request.date,
      weekday: isoWeekday(request.date),
      services: byOpening(serviceRows.filter((s) => serviceAt([s], request.date, request.time, true))).map((s) => ({
        name: s.name,
        openStart: s.openStart,
        openEnd: s.openEnd,
        days: [...s.days].sort((a, b) => a - b),
      })),
    },
  };
}

function outsideEveryServiceReason(serviceRows: ServiceRow[]): Reason {
  return {
    code: "outside_hours",
    message: "The time is outside every service.",
    details: {
      rule: "hours",
      services: byOpening(serviceRows).map((s) => ({ name: s.name, openStart: s.openStart, openEnd: s.openEnd })),
    },
  };
}

/** Inside a service: the start has to be on the slot grid and not after the last seating. */
function serviceGridReasons(venue: ChannelVenue, service: ServiceRow, request: SlotRequest): Reason[] {
  const reasons: Reason[] = [];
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
        previous: toTime(previous % DAY_MINUTES),
        next: next < end && next <= lastSeating ? toTime(next % DAY_MINUTES) : null,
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
        lastSeating: toTime(lastSeating % DAY_MINUTES),
      },
    });
  }
  return reasons;
}

function hoursReasons(venue: ChannelVenue, serviceRows: ServiceRow[], request: SlotRequest, service: ServiceRow | null): Reason[] {
  if (service) return serviceGridReasons(venue, service, request);
  const closedDay = serviceAt(serviceRows, request.date, request.time, true);
  return [closedDay ? closedWeekdayReason(serviceRows, request) : outsideEveryServiceReason(serviceRows)];
}

function leadTimeReason(venue: ChannelVenue, request: SlotRequest, startsAt: Date, now: number): Reason | null {
  const leadMs = venue.leadTimeMinutes * 60000;
  if (request.walkIn || !(venue.leadTimeMinutes > 0 || venue.refusePast) || startsAt.getTime() - now >= leadMs) return null;
  const earliest = new Date(Math.ceil((now + leadMs) / 60000) * 60000);
  return {
    code: "lead_time_violation",
    message: "The time is within the lead time.",
    details: {
      leadTimeMinutes: venue.leadTimeMinutes,
      earliest: localDateTime(earliest, venue.timezone),
    },
  };
}

function horizonReason(venue: ChannelVenue, request: SlotRequest, now: number): Reason | null {
  if (request.walkIn || venue.maxAdvanceDays === null) return null;
  const latest = addDays(localDateTime(new Date(now), venue.timezone).date, venue.maxAdvanceDays);
  if (request.date <= latest) return null;
  return {
    code: "beyond_booking_horizon",
    message: "The date is further ahead than the venue takes bookings.",
    details: { maxAdvanceDays: venue.maxAdvanceDays, latest },
  };
}

function blockedDateReason(venue: ChannelVenue, request: SlotRequest): Reason | null {
  const blocked = request.walkIn ? undefined : blockedRange(venue.blockedDates, request.date);
  if (!blocked) return null;
  return {
    code: "date_blocked",
    message: "The venue takes no bookings on that date.",
    details: { from: blocked.from, to: blocked.to },
  };
}

/** How far, in minutes, a time of day lies from a service's window: 0 inside it. */
function distanceTo(service: ServiceRow, time: string): number {
  const { start, end } = serviceWindow(service.openStart, service.openEnd);
  const minute = normalizeMinute(toMinutes(time), start);
  if (minute < end) return 0;
  return Math.min(minute - end, start + DAY_MINUTES - minute);
}

/**
 * The opening hours a time belongs to: the ones that serve it, else the nearest ones of that weekday, the later on a
 * tie, else the nearest of any day. Null only when the venue has no opening hours. A booking staff make outside the
 * hours is filed under them (ADR-0033), so it shows with the parties around it.
 */
export function homeService(serviceRows: ServiceRow[], date: string, time: string): ServiceRow | null {
  const serving = serviceAt(serviceRows, date, time);
  if (serving) return serving;
  const that = serviceRows.filter((service) => servesDate(service, date));
  const pool = that.length ? that : serviceRows;
  const ranked = [...pool].sort((a, b) => distanceTo(a, time) - distanceTo(b, time) || b.openStart.localeCompare(a.openStart));
  return ranked[0] ?? null;
}

/**
 * The reasons a time cannot be booked. `staff`: the restaurant's own write. Opening hours limit what guests can book,
 * not what the restaurant decides, so a staff write is not held to them, and its time is filed under `homeService`
 * (ADR-0033). The lead time, the horizon and closed dates apply to everyone, as before.
 */
export function timeReasons(
  venue: ChannelVenue,
  serviceRows: ServiceRow[],
  request: SlotRequest,
  startsAt: Date,
  now: number,
  staff = false,
): { service: ServiceRow | null; reasons: Reason[] } {
  const served = serviceAt(serviceRows, request.date, request.time);
  const clockAndDate = [
    leadTimeReason(venue, request, startsAt, now),
    horizonReason(venue, request, now),
    blockedDateReason(venue, request),
  ].filter((reason): reason is Reason => reason !== null);
  if (staff) return { service: homeService(serviceRows, request.date, request.time), reasons: clockAndDate };
  return { service: served, reasons: [...hoursReasons(venue, serviceRows, request, served), ...clockAndDate] };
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
