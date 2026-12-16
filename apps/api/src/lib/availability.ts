import { servicesOf, venueOf } from "./reservation-channel";
import { serviceAt, servesDate } from "./reservation-rules";
import type { AvailabilitySlot, ChannelVenue, Db, Explanation, ServiceRow, SlotRequest } from "./reservation-types";
import { evaluateSlots } from "./slot-evaluation";
import { addDays, serviceWindow, toMinutes, toTime } from "./time";

export interface GridSlot {
  date: string;
  time: string;
  available: boolean;
  /** The codes of the reasons that rule the slot out. Internal: no answer carries them. */
  codes: string[];
}

export async function gridAvailability(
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
        const request = { date: addDays(date, Math.floor(m / (24 * 60))), time: toTime(m % (24 * 60)), partySize, zone, walkIn: false };
        // A time where hours overlap is listed once, under the hours a booking then is filed under.
        if (serviceAt(serviceRows, request.date, request.time) === service) requests.push(request);
      }
      return { service, requests };
    });
  const judged = await evaluateSlots(db, venue, serviceRows, starts.flatMap(({ requests }) => requests));
  const result: Record<string, GridSlot[]> = {};
  let next = 0;
  for (const { service, requests } of starts) {
    result[service.name] = requests.flatMap((request) => {
      const reasons = judged[next++];
      if (reasons.some((r) => r.code === "outside_hours")) return [];
      return [{ date: request.date, time: request.time, available: reasons.length === 0, codes: reasons.map((r) => r.code) }];
    });
  }
  return result;
}

export async function getAvailability(db: Db, venueId: string, date: string, partySize: number): Promise<Record<string, AvailabilitySlot[]>> {
  const venue = await venueOf(db, venueId);
  if (!venue) return {};
  const serviceRows = await servicesOf(db, venueId);
  const grid = await gridAvailability(db, venue, serviceRows, date, partySize, "");
  const result: Record<string, AvailabilitySlot[]> = {};
  for (const [name, slots] of Object.entries(grid)) {
    result[name] = slots.map((s) => ({ time: s.time, available: s.available, type: "free" }));
  }
  return result;
}

export async function explainSlot(
  db: Db,
  venueId: string,
  query: { date: string; time: string; partySize: number; zone?: string },
): Promise<Explanation | null> {
  const venue = await venueOf(db, venueId);
  if (!venue) return null;
  const serviceRows = await servicesOf(db, venueId);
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
