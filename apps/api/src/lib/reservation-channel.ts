import { eq } from "drizzle-orm";
import { services, venues } from "../db/schema";
import type { Channel, ChannelVenue, Db, DbTx, ServiceRow, VenueRow } from "./reservation-types";

export const STAFF: Channel = { kind: "staff" };

export async function venueOf(exec: Db | DbTx, venueId: string) {
  return (
    await exec.select().from(venues).where(eq(venues.id, venueId)).limit(1)
  )[0];
}

export function servicesOf(exec: Db | DbTx, venueId: string) {
  return exec.select().from(services).where(eq(services.venueId, venueId));
}

function stricterHorizon(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/** The public horizon when neither the venue nor its online settings set one (ADR-0017, amendment of 2026-11-17). */
export const PUBLIC_DEFAULT_MAX_ADVANCE_DAYS = 365;

/**
 * The venue and services as the channel sees them. The public channel narrows
 * them with the online limits and turns the overbooking ceiling off, so every
 * reason function applies the online rules without knowing about them.
 */
export function applyChannel(
  venue: VenueRow,
  serviceRows: ServiceRow[],
  channel: Channel,
): { venue: ChannelVenue; serviceRows: ServiceRow[] } {
  if (channel.kind === "staff") return { venue, serviceRows };
  const { rules } = channel;
  const { weekdays } = rules;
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
        days: weekdays === null ? s.days : s.days.filter((d) => weekdays.includes(d)),
        minPartySize: Math.max(s.minPartySize ?? 1, rules.minPartySize),
        maxPartySize: Math.min(s.maxPartySize ?? rules.maxPartySize, rules.maxPartySize),
      })),
  };
}
