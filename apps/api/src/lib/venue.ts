import { randomUUID } from "node:crypto";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  guestAudit,
  guests,
  reservations,
  tombstones,
  venueMemberships,
  venues,
  waitlist,
} from "../db/schema";
import type * as schema from "../db/schema";
import type { CountryCode } from "libphonenumber-js";
import type { DateRange } from "./booking-policy";
import { consentColumns } from "./consent";
import { seedBookingLocale } from "./online-booking";
import { appendEvents, type NewEvent } from "./events";
import type { Origin } from "./origin";
import { countBlocklistEntries, guestContactKeys } from "./blocklist";
import { normalizeContact, venueCountry } from "./contact";
import { forgetMergeState, lockReservations, movedAtMerge } from "./guests";
import { ratingColumns } from "./rating";
import { reconfirmationColumns } from "./reconfirmation";
import { sha256Hex } from "./sha256";
import { deleteLinks } from "./self-service";
import type { TurnTime } from "./turn-times";

export type Db = NodePgDatabase<typeof schema>;
export type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface VenueConfig {
  enabled: boolean;
  noticeAddress: string;
  notificationsEnabled: boolean;
  resendConfigured: boolean;
  fromEmail: string;
  slotIntervalMinutes: number;
  leadTimeMinutes: number;
  lastSeatingOffsetMinutes: number;
  phoneCountry: string | null;
  turnTimes?: TurnTime[];
  overbookingCeiling: number;
  maxAdvanceDays: number | null;
  maxActivePerGuestPerDay: number | null;
  blockedDates: DateRange[];
}

export type ConfigResult =
  | { ok: true; config: VenueConfig }
  | { ok: false; code: "notice_address_required" | "venue_not_found" };

export interface ErasureResult {
  erasedReservations: number;
  erasedGuests: number;
  erasedWaitlistEntries: number;
  blocklistEntriesKept: number;
}

export async function createVenue(
  db: Db,
  userId: string,
  input: { id?: string; name: string; timezone?: string; locale?: string },
): Promise<{ id: string }> {
  const id = input.id ?? randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(venues).values({
      id,
      name: input.name,
      timezone: input.timezone ?? "UTC",
      enabled: false,
    });
    await tx.insert(venueMemberships).values({
      userId,
      venueId: id,
      role: "admin",
    });
    if (input.locale) await seedBookingLocale(tx, id, input.locale);
  });
  return { id };
}

type VenueRow = typeof venues.$inferSelect;

/** The stored settings a venue's config shows. */
type ConfigColumns = Pick<
  VenueRow,
  | "enabled"
  | "noticeAddress"
  | "notificationsEnabled"
  | "resendApiKey"
  | "fromEmail"
  | "slotIntervalMinutes"
  | "leadTimeMinutes"
  | "lastSeatingOffsetMinutes"
  | "phoneCountry"
  | "turnTimes"
  | "overbookingCeiling"
  | "maxAdvanceDays"
  | "maxActivePerGuestPerDay"
  | "blockedDates"
>;

function configOf(venue: ConfigColumns): VenueConfig {
  return {
    enabled: venue.enabled,
    noticeAddress: venue.noticeAddress,
    notificationsEnabled: venue.notificationsEnabled,
    resendConfigured: venue.resendApiKey != null,
    fromEmail: venue.fromEmail,
    slotIntervalMinutes: venue.slotIntervalMinutes,
    leadTimeMinutes: venue.leadTimeMinutes,
    lastSeatingOffsetMinutes: venue.lastSeatingOffsetMinutes,
    phoneCountry: venue.phoneCountry,
    ...turnTimesField(venue.turnTimes),
    overbookingCeiling: venue.overbookingCeiling,
    maxAdvanceDays: venue.maxAdvanceDays,
    maxActivePerGuestPerDay: venue.maxActivePerGuestPerDay,
    blockedDates: venue.blockedDates,
  };
}

export async function getConfig(db: Db, venueId: string): Promise<VenueConfig | null> {
  const venue = (
    await db.select().from(venues).where(eq(venues.id, venueId)).limit(1)
  )[0];
  if (!venue) return null;
  return configOf(venue);
}

function turnTimesField(turnTimes: TurnTime[]): { turnTimes?: TurnTime[] } {
  return turnTimes.length > 0 ? { turnTimes } : {};
}

interface ConfigInput {
  enabled?: boolean;
  noticeAddress?: string;
  notificationsEnabled?: boolean;
  resendApiKey?: string;
  fromEmail?: string;
  slotIntervalMinutes?: number;
  leadTimeMinutes?: number;
  lastSeatingOffsetMinutes?: number;
  phoneCountry?: CountryCode | null;
  turnTimes?: TurnTime[];
  overbookingCeiling?: number;
  maxAdvanceDays?: number | null;
  maxActivePerGuestPerDay?: number | null;
  blockedDates?: DateRange[];
}

/** The value the input sets, null included, or else the stored one. */
function given<T>(value: T | undefined, stored: T): T {
  return value !== undefined ? value : stored;
}

/** An empty key removes the stored one. */
function resendKeyOf(input: ConfigInput, venue: VenueRow): string | null {
  if (input.resendApiKey === undefined) return venue.resendApiKey;
  return input.resendApiKey === "" ? null : input.resendApiKey;
}

/** The stored settings with the input's laid over them. */
function mergedConfig(venue: VenueRow, input: ConfigInput): ConfigColumns {
  return {
    enabled: input.enabled ?? venue.enabled,
    noticeAddress: given(input.noticeAddress, venue.noticeAddress),
    notificationsEnabled: input.notificationsEnabled ?? venue.notificationsEnabled,
    resendApiKey: resendKeyOf(input, venue),
    fromEmail: given(input.fromEmail, venue.fromEmail),
    slotIntervalMinutes: input.slotIntervalMinutes ?? venue.slotIntervalMinutes,
    leadTimeMinutes: input.leadTimeMinutes ?? venue.leadTimeMinutes,
    lastSeatingOffsetMinutes: input.lastSeatingOffsetMinutes ?? venue.lastSeatingOffsetMinutes,
    phoneCountry: given<string | null>(input.phoneCountry, venue.phoneCountry),
    turnTimes: input.turnTimes ?? venue.turnTimes,
    overbookingCeiling: input.overbookingCeiling ?? venue.overbookingCeiling,
    maxAdvanceDays: given(input.maxAdvanceDays, venue.maxAdvanceDays),
    maxActivePerGuestPerDay: given(input.maxActivePerGuestPerDay, venue.maxActivePerGuestPerDay),
    blockedDates: input.blockedDates ?? venue.blockedDates,
  };
}

export async function setConfig(db: Db, venueId: string, input: ConfigInput): Promise<ConfigResult> {
  // The merge reads every column and writes every column back, so two updates to different fields would lose one.
  // FOR NO KEY UPDATE serializes config writers and still lets bookings (plain reads, FOR KEY SHARE on inserts) through.
  return db.transaction(async (tx) => {
    const venue = (
      await tx.select().from(venues).where(eq(venues.id, venueId)).for("no key update").limit(1)
    )[0];
    if (!venue) return { ok: false, code: "venue_not_found" };
    const columns = mergedConfig(venue, input);
    if (columns.enabled && columns.noticeAddress === "") {
      return { ok: false, code: "notice_address_required" };
    }
    await tx.update(venues).set(columns).where(eq(venues.id, venueId));
    return { ok: true, config: configOf(columns) };
  });
}

/** Who an erasure is for: a guest (by id or contact) or the reservations a principal owns. */
interface EraseRequest {
  venue: VenueRow;
  venueId: string;
  guestId: string | undefined;
  principal: string | undefined;
  actor: string;
  origin: Origin | null;
}

type Targets = Awaited<ReturnType<typeof resolveTargets>>;

export async function erase(
  db: Db,
  venueId: string,
  guestId?: string,
  principal?: string,
  actor = "",
  origin: Origin | null = null,
): Promise<ErasureResult> {
  const venue = (await db.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  if (!venue || (!guestId && !principal)) {
    return { erasedReservations: 0, erasedGuests: 0, erasedWaitlistEntries: 0, blocklistEntriesKept: 0 };
  }
  const request: EraseRequest = { venue, venueId, guestId, principal, actor, origin };
  return db.transaction((tx) => eraseInTx(tx, request));
}

async function eraseInTx(tx: DbTx, request: EraseRequest): Promise<ErasureResult> {
  const { venue, venueId, guestId, principal } = request;
  // Lock order, shared with the other writers: reservation rows (by id), then their links, then the waitlist
  // entry, then the guests. A first pass reads without locks to learn what to lock; the second pass repeats
  // the reads under the guest locks and so also sees what committed in between.
  const first = await resolveTargets(tx, venue, venueId, guestId, principal, false);
  await lockReservations(tx, venueId, first.matches.map((m) => m.id));
  await deleteLinks(tx, venueId, first.matches.map((m) => m.id));
  const erasedEarly = await eraseWaitlistOf(tx, request, first);
  const resolved = await resolveTargets(tx, venue, venueId, guestId, principal, true);
  const { contactKey, byGuest, matches } = resolved;
  const family = await linkedFamily(tx, venueId, guestId ? [] : matches);
  const erasedEvents = await eraseReservations(tx, venueId, matches, request.origin);

  const targets = guestId ? byGuest : await unreferenced(tx, venueId, family);
  const targetIds = targets.map((g) => g.id);
  await deleteGuests(tx, venueId, targetIds, request.actor);

  const erasedWaitlistEntries = erasedEarly + (await eraseWaitlistOf(tx, request, resolved));
  const blocklistEntriesKept = await countBlocklistEntries(tx, venueId, [
    ...targets.flatMap(guestContactKeys),
    ...(contactKey ? [contactKey] : []),
  ]);
  await appendEvents(tx, venueId, erasedEvents);
  return { erasedReservations: matches.length, erasedGuests: targetIds.length, erasedWaitlistEntries, blocklistEntriesKept };
}

/** The waitlist entries of the guest's contacts. Only an erasure of a guest covers them. */
async function eraseWaitlistOf(tx: DbTx, request: EraseRequest, { contact, contactKey, byGuest }: Targets): Promise<number> {
  if (!request.guestId) return 0;
  return deleteWaitlist(tx, request.venue, contact, [
    ...byGuest.flatMap((g) => [g.email, g.phone]),
    contactKey?.value ?? null,
  ]);
}

/** The guests of the matched reservations, locked, with every guest merged into them. */
async function linkedFamily(tx: DbTx, venueId: string, matches: Matched[]): Promise<Guest[]> {
  const linked = [...new Set(matches.flatMap((m) => (m.guestId ? [m.guestId] : [])))];
  const linkedGuests =
    linked.length > 0
      ? await tx
          .select()
          .from(guests)
          .where(and(eq(guests.venueId, venueId), inArray(guests.id, linked)))
          .for("update")
      : [];
  return withMerged(tx, venueId, linkedGuests);
}

async function deleteGuests(tx: DbTx, venueId: string, targetIds: string[], actor: string): Promise<void> {
  if (targetIds.length > 0) {
    await tx.delete(guests).where(and(eq(guests.venueId, venueId), inArray(guests.id, targetIds)));
    await tx
      .insert(guestAudit)
      .values(targetIds.map((id) => ({ venueId, guestId: id, action: "erased" as const, principal: actor })));
  }
  await forgetMergeState(tx, venueId, targetIds);
}

type Matched = { id: string; version: number; guestId: string | null };

/** The guest named by id, or else the guests with that contact, each with every guest merged into it. */
async function namedGuests(tx: DbTx, venue: VenueRow, venueId: string, guestId: string | undefined, lock: boolean) {
  let idQuery = tx
    .select()
    .from(guests)
    .where(and(eq(guests.venueId, venueId), eq(guests.id, guestId ?? "")))
    .orderBy(guests.id)
    .$dynamic();
  if (lock) idQuery = idQuery.for("update");
  const byId = guestId ? await idQuery : [];
  const contact = guestId && byId.length === 0 ? guestId : null;
  const contactKey = contact ? normalizeContact(contact, venueCountry(venue)) : null;
  let contactQuery = tx
    .select()
    .from(guests)
    .where(
      and(
        eq(guests.venueId, venueId),
        contactKey?.kind === "email" ? eq(guests.email, contactKey.value) : eq(guests.phone, contactKey?.value ?? ""),
      ),
    )
    .orderBy(guests.id)
    .$dynamic();
  if (lock) contactQuery = contactQuery.for("update");
  const byContact = contactKey ? await contactQuery : [];
  const byGuest = await withMerged(tx, venueId, [...byId, ...byContact], lock);
  return { contact, contactKey, byGuest };
}

/** The reservations an erasure covers: the guest's, those moved away from it at a merge and those booked with its contact, or the principal's. */
function ownedBy(guestId: string | undefined, principal: string | undefined, byGuest: Guest[], moved: string[], contact: string | null) {
  if (!guestId) return eq(reservations.ownerPrincipal, principal as string);
  return or(
    byGuest.length > 0 ? inArray(reservations.guestId, byGuest.map((g) => g.id)) : undefined,
    moved.length > 0 ? inArray(reservations.id, moved) : undefined,
    contact ? eq(reservations.guestContact, contact) : undefined,
    // A joined party one of whose members gave this contact (ADR-0035).
    contact ? sql`${reservations.joined} @> ${JSON.stringify({ members: [{ contact }] })}::jsonb` : undefined,
  );
}

/**
 * Who and what an erasure covers. With `lock` the guests and the matched reservations are row-locked
 * (reservations in id order); without it the reads take no lock, to learn what the locks must cover.
 */
async function resolveTargets(
  tx: DbTx,
  venue: VenueRow,
  venueId: string,
  guestId: string | undefined,
  principal: string | undefined,
  lock: boolean,
) {
  const { contact, contactKey, byGuest } = await namedGuests(tx, venue, venueId, guestId, lock);
  const moved = await movedAtMerge(tx, venueId, byGuest);
  const owned = ownedBy(guestId, principal, byGuest, moved, contact);
  let matchQuery = tx
    .select({ id: reservations.id, version: reservations.version, guestId: reservations.guestId })
    .from(reservations)
    .where(and(eq(reservations.venueId, venueId), eq(reservations.erased, false), owned))
    .orderBy(reservations.id)
    .$dynamic();
  if (lock) matchQuery = matchQuery.for("update");
  const matches: Matched[] = owned ? await matchQuery : [];
  return { contact, contactKey, byGuest, matches };
}

/**
 * Blanks the reservations and writes their tombstones. It returns their `erased` events instead of writing them:
 * the caller appends them as its last statement, so the events lock is held only for that tail (lib/events.ts).
 */
export async function eraseReservations(
  tx: DbTx,
  venueId: string,
  rows: { id: string; version: number }[],
  origin: Origin | null = null,
): Promise<NewEvent[]> {
  await deleteLinks(tx, venueId, rows.map((m) => m.id));
  const erased: NewEvent[] = [];
  for (const m of rows) {
    const hash = await sha256Hex(m.id);
    await tx
      .update(reservations)
      .set({
        guestName: "",
        guestContact: "",
        guestId: null,
        guestLocale: null,
        ...consentColumns("unknown"),
        ...ratingColumns(null),
        commentary: "",
        joined: null,
        ...reconfirmationColumns("none"),
        erased: true,
      })
      .where(and(eq(reservations.venueId, venueId), eq(reservations.id, m.id)));
    // A cancel already wrote this reservation's tombstone, with the same hash.
    await tx.insert(tombstones).values({ reservationId: m.id, venueId, hash }).onConflictDoNothing();
    erased.push({ type: "erased", reservationId: m.id, version: m.version, tombstoneHash: hash, origin });
  }
  return erased;
}

type Guest = typeof guests.$inferSelect;

export async function withMerged(tx: DbTx, venueId: string, roots: Guest[], lock = true): Promise<Guest[]> {
  const found = new Map(roots.map((g) => [g.id, g]));
  let frontier = [...found.keys()];
  while (frontier.length > 0) {
    let query = tx
      .select()
      .from(guests)
      .where(and(eq(guests.venueId, venueId), inArray(guests.mergedInto, frontier)))
      .orderBy(guests.id)
      .$dynamic();
    if (lock) query = query.for("update");
    const absorbed = await query;
    frontier = absorbed.filter((g) => !found.has(g.id)).map((g) => g.id);
    for (const g of absorbed) found.set(g.id, g);
  }
  return [...found.values()];
}

async function unreferenced(tx: DbTx, venueId: string, family: Guest[]): Promise<Guest[]> {
  if (family.length === 0) return [];
  const byId = new Map(family.map((g) => [g.id, g]));
  const top = (g: Guest): string => {
    let cur = g;
    for (let next = cur.mergedInto ? byId.get(cur.mergedInto) : undefined; next; ) {
      cur = next;
      next = cur.mergedInto ? byId.get(cur.mergedInto) : undefined;
    }
    return cur.id;
  };
  const stillUsed = await tx
    .selectDistinct({ guestId: reservations.guestId })
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
        eq(reservations.erased, false),
        inArray(reservations.guestId, [...byId.keys()]),
      ),
    );
  const kept = new Set(stillUsed.flatMap((r) => (r.guestId ? [top(byId.get(r.guestId) as Guest)] : [])));
  return family.filter((g) => !kept.has(top(g)));
}

async function deleteWaitlist(
  tx: DbTx,
  venue: typeof venues.$inferSelect,
  contact: string | null,
  keys: (string | null)[],
): Promise<number> {
  const wanted = new Set(keys.filter((k): k is string => k !== null));
  const country = venueCountry(venue);
  const rows = await tx
    .select({ id: waitlist.id, guestContact: waitlist.guestContact })
    .from(waitlist)
    .where(and(eq(waitlist.venueId, venue.id), ne(waitlist.guestContact, "")));
  const ids = rows
    .filter((r) => r.guestContact === contact || wanted.has(normalizeContact(r.guestContact, country)?.value ?? ""))
    .map((r) => r.id);
  if (ids.length === 0) return 0;
  // Lock the entries before deleting them, the order a seat or a cancel of an entry takes.
  await tx
    .select({ id: waitlist.id })
    .from(waitlist)
    .where(and(eq(waitlist.venueId, venue.id), inArray(waitlist.id, ids)))
    .orderBy(waitlist.id)
    .for("update");
  await tx.delete(waitlist).where(and(eq(waitlist.venueId, venue.id), inArray(waitlist.id, ids)));
  return ids.length;
}
