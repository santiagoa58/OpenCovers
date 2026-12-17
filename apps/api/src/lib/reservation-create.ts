import { and, count, eq, gt, inArray, sql } from "drizzle-orm";
import { idempotencyKeys, reservations, tableAllocations } from "../db/schema";
import { countBlocklistEntries } from "./blocklist";
import { normalizeCommentary } from "./commentary";
import { consentColumns } from "./consent";
import { normalizeContact, venueCountry } from "./contact";
import { appendEvents } from "./events";
import { linkGuest } from "./guests";
import { claimKey } from "./idempotency";
import { loadLayoutRoom, unavailableDetails } from "./layouts";
import { ratingColumns } from "./rating";
import { reconfirmationColumns } from "./reconfirmation";
import { madeByStaff } from "./origin";
import { applyChannel, STAFF, servicesOf, venueOf } from "./reservation-channel";
import { ReservationError, replanOnConflict, writeFailure } from "./reservation-errors";
import { bookingWindow, serviceReasons, TIME, timeReasons } from "./reservation-rules";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import { hasOverbookRoom, namedSeats, tableReasons } from "./reservation-tables";
import type {
  Channel,
  ChannelVenue,
  CreateReservationInput,
  Db,
  DbTx,
  Reason,
  ServiceRow,
  VenueRow,
  WalkInInput,
  WriteErrorCode,
  WriteResult,
} from "./reservation-types";
import { mintLink, rotateLink } from "./self-service";
import { lockPlanner } from "./table-locks";
import { isCalendarDate, nowInTimezone } from "./time";

// An erased booking answers a public replay like a malformed body: nothing of it comes back (C53).
async function isErased(tx: DbTx, venueId: string, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ erased: reservations.erased })
    .from(reservations)
    .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)));
  return row?.erased ?? true;
}

const contactKeyOf = (venue: VenueRow, input: CreateReservationInput) =>
  input.guestContact != null ? normalizeContact(String(input.guestContact), venueCountry(venue)) : null;

type ContactKey = NonNullable<ReturnType<typeof contactKeyOf>>;

function lockGuestKey(tx: DbTx, name: string) {
  return tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`);
}

async function assertGuestDayRoom(tx: DbTx, venue: VenueRow, guestId: string, date: string, cap: number) {
  const [{ held }] = await tx
    .select({ held: count() })
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venue.id),
        eq(reservations.guestId, guestId),
        eq(reservations.date, date),
        inArray(reservations.status, ACTIVE_STATUSES),
      ),
    );
  if (held >= cap) throw new ReservationError("guest_booking_limit");
}

async function assertOnlineRoom(tx: DbTx, venue: VenueRow, guestId: string, openCap: number) {
  const [{ held }] = await tx
    .select({ held: count() })
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venue.id),
        eq(reservations.guestId, guestId),
        eq(reservations.bookedVia, "widget"),
        eq(reservations.status, "booked"),
        gt(reservations.startsAt, sql`now()`),
      ),
    );
  if (held >= openCap) throw new ReservationError("online_booking_limit");
}

const guestDayLock = (venue: VenueRow, contactKey: ContactKey, date: string) =>
  `guest-day:${venue.id}:${contactKey.kind}:${contactKey.value}:${date}`;

const onlineOpenLock = (venue: VenueRow, contactKey: ContactKey) => `online-open:${venue.id}:${contactKey.kind}:${contactKey.value}`;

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
  if (cap !== null) await lockGuestKey(tx, guestDayLock(venue, contactKey, input.date));
  if (openCap !== null) await lockGuestKey(tx, onlineOpenLock(venue, contactKey));
  const guest = await linkGuest(tx, venue.id, contactKey, input.guestName ?? "", startsAt, input.ownerPrincipal ?? "");
  if (cap !== null) await assertGuestDayRoom(tx, venue, guest.id, input.date, cap);
  if (openCap !== null) await assertOnlineRoom(tx, venue, guest.id, openCap);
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
    joined: input.joined,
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

type Refusal = { code: WriteErrorCode; details?: Record<string, unknown> };

/** Everything a create decided before its transaction. */
interface CreatePlan {
  id: string;
  key: string;
  venue: ChannelVenue;
  input: CreateReservationInput;
  channel: Channel;
  service: ServiceRow | null;
  refusal: Refusal | null;
  zone: string;
  walkIn: boolean;
  autoAssign: boolean;
  openCap: number | null;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Explicit table ids must be distinct tables of this venue (venue isolation: another venue's id is unknown).
 * One read answers every check, so a table removed meanwhile is an unknown table and never a short one.
 */
async function namedTablesRefusal(db: Db, plan: Omit<CreatePlan, "refusal">, named: string[]): Promise<Refusal | null> {
  const { venue, startsAt, endsAt, zone } = plan;
  const layout = await loadLayoutRoom(db, venue.id, venue.timezone, startsAt);
  const found = layout.book.tables.filter((t) => named.includes(t.id));
  const seats = layout.seatsDuring(named, startsAt, endsAt);
  if (new Set(named).size !== named.length || found.length !== named.length) return { code: "invalid_request" };
  if (seats === null) {
    return { code: "table_unavailable", details: unavailableDetails(layout, layout.whyUnavailable(named, startsAt, endsAt)) };
  }
  if (plan.input.partySize > seats) return { code: "party_size_too_large" };
  if (zone !== "" && found.some((t) => t.zone !== zone)) return { code: "invalid_request" };
  return null;
}

async function createRefusal(db: Db, storedVenue: VenueRow, plan: Omit<CreatePlan, "refusal">, reasons: Reason[]): Promise<Refusal | null> {
  // ADR-0030: the venue's `enabled` switch decides whether a key may add a reservation. Staff and the venue's own
  // booking page, which has its own switch, are not held to it. It comes before the other refusals because no
  // change to the request gets past it.
  const byKey = plan.input.origin?.channel === "api" || plan.input.origin?.channel === "mcp";
  if (byKey && !storedVenue.enabled) return { code: "venue_not_enabled" };
  // A staff write needs no opening hours (ADR-0033): a venue without any files it under none.
  const code = reasons[0]?.code ?? (plan.service || madeByStaff(plan.input.origin) ? null : "outside_hours");
  if (code) return { code };
  if (plan.autoAssign) return null;
  return namedTablesRefusal(db, plan, plan.input.tableIds as string[]);
}

async function replayCreate(tx: DbTx, plan: CreatePlan, existing: { kind: string; reservationId: string; version: number }) {
  const venueId = plan.venue.id;
  if (existing.kind !== "create") throw new ReservationError("invalid_request");
  if (plan.channel.kind === "public" && (await isErased(tx, venueId, existing.reservationId))) {
    throw new ReservationError("invalid_request");
  }
  // Only a hash of the token is stored, so a public repeat cannot return the first token. It rotates.
  const link = plan.channel.kind === "public" ? await rotateLink(tx, venueId, existing.reservationId) : undefined;
  const selfServiceToken = link === undefined ? undefined : (link?.token ?? null);
  return { id: existing.reservationId, version: existing.version, selfServiceToken };
}

/** The tables the engine picks for a party that named none: an empty list when it overbooks. */
async function assignTables(tx: DbTx, plan: CreatePlan): Promise<string[]> {
  const { venue, zone, startsAt, endsAt, input } = plan;
  await lockPlanner(tx, venue.id);
  const fit = await tableReasons(tx, venue, startsAt, endsAt, input.partySize, zone, undefined, !madeByStaff(input.origin));
  if (fit.ok) return fit.tableIds;
  const taken = fit.reason.code === "no_suitable_table" || (zone !== "" && fit.reason.code === "party_size_too_large");
  if (plan.channel.kind === "public" && taken) {
    // In a zone the party may exceed the zone's seats: that is also a taken slot, and never carries a count (C66).
    throw new ReservationError("slot_taken");
  }
  if (
    fit.reason.code === "no_suitable_table" &&
    !plan.walkIn &&
    (await hasOverbookRoom(tx, venue, startsAt, endsAt, input.partySize, { lock: true }))
  ) {
    return [];
  }
  // A member is told which tables could be joined, and chooses (ADR-0035).
  const joinable = fit.reason.code === "no_suitable_table" ? fit.reason.details.joinable : undefined;
  throw new ReservationError(fit.reason.code, joinable ? { joinable } : undefined);
}

async function tablesFor(tx: DbTx, plan: CreatePlan): Promise<string[]> {
  if (plan.autoAssign) return assignTables(tx, plan);
  const named = plan.input.tableIds ?? [];
  // The check before the transaction ran outside it. This one holds the room, so a table closed or removed since is refused.
  if ((await namedSeats(tx, plan.venue, named, plan.startsAt, plan.endsAt)) < plan.input.partySize) {
    throw new ReservationError("party_size_too_large");
  }
  return named;
}

async function writeCreate(tx: DbTx, plan: CreatePlan) {
  const { id, key, venue, input, channel, service, refusal, startsAt, endsAt } = plan;
  const venueId = venue.id;
  const existing = await claimKey(tx, venueId, key);
  if (existing) return replayCreate(tx, plan, existing);
  if (refusal || (!service && !madeByStaff(input.origin))) throw new ReservationError(refusal?.code ?? "outside_hours", refusal?.details);
  const guest = await claimGuest(tx, venue, input, { startsAt, walkIn: plan.walkIn, openCap: plan.openCap });
  const tableIds = await tablesFor(tx, plan);
  await insertReservation(tx, venue, input, {
    id, service: service?.name ?? "", startsAt, endsAt, guestId: guest?.id ?? null, tableIds, walkIn: plan.walkIn,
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
  const { venue, serviceRows } = applyChannel(storedVenue, await servicesOf(db, venueId), channel);
  const zone = input.zone ?? "";
  const walkIn = input.initialStatus === "seated";
  const request = { date: input.date, time: input.time, partySize: input.partySize, zone, walkIn, durationMinutes: input.durationMinutes };
  const { startsAt, endsAt } = bookingWindow(venue, request);
  const { service, reasons } = timeReasons(venue, serviceRows, request, startsAt, Date.now(), madeByStaff(input.origin));
  reasons.push(...serviceReasons(service, request));
  const openCap = channel.kind === "public" ? channel.rules.maxOpenBookingsPerContact : null;
  const autoAssign = !input.tableIds || input.tableIds.length === 0;
  const unjudged = { id: crypto.randomUUID(), key, venue, input, channel, service, zone, walkIn, autoAssign, openCap, startsAt, endsAt };
  // A refusal binds a first attempt only. The key is looked up first, so a replay of a create that succeeded
  // returns the stored answer whatever the rules or the clock say now (C2, C58).
  const plan: CreatePlan = { ...unjudged, refusal: await createRefusal(db, storedVenue, unjudged, reasons) };
  try {
    const result = await replanOnConflict(autoAssign, () => db.transaction((tx) => writeCreate(tx, plan)));
    return { ok: true, ...result };
  } catch (error) {
    return writeFailure(error);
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
