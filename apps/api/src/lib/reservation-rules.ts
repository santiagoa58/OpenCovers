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
export function serviceAt(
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

export function timeReasons(
  venue: ChannelVenue,
  serviceRows: ServiceRow[],
  request: SlotRequest,
  startsAt: Date,
  now: number,
): { service: ServiceRow | null; reasons: Reason[] } {
  const service = serviceAt(serviceRows, request.date, request.time);
  const clockAndDate = [
    leadTimeReason(venue, request, startsAt, now),
    horizonReason(venue, request, now),
    blockedDateReason(venue, request),
  ].filter((reason): reason is Reason => reason !== null);
  return { service, reasons: [...hoursReasons(venue, serviceRows, request, service), ...clockAndDate] };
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
