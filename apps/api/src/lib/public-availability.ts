import { type GridSlot, gridAvailability } from "./availability";
import { applyChannel, servicesOf, venueOf } from "./reservation-channel";
import { serviceAt } from "./reservation-rules";
import type { ChannelVenue, Db, OnlineRules, ServiceRow } from "./reservation-types";
import { evaluateSlots } from "./slot-evaluation";
import { addDays, localDateTime } from "./time";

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
  return applyChannel(stored, await servicesOf(db, venueId), {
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
