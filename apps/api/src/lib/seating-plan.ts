import { createHash } from "node:crypto";
import { joinedSchema } from "./joined";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { idempotencyKeys, reservations, services, tableAllocations, tables, tombstones, venues } from "../db/schema";
import { COMMENTARY_MAX_LENGTH } from "./commentary";
import type { ErrorCode } from "./errors";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import { heldSeats, loadLayoutRoom, unavailableDetails } from "./layouts";
import { madeByStaff, type Origin } from "./origin";
import { claimGuest, insertReservation } from "./reservation-create";
import { ReservationError } from "./reservation-errors";
import { serviceReasons, TIME, timeReasons } from "./reservation-rules";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import { hasOverbookRoom } from "./reservation-tables";
import type { CreateReservationInput, Db, DbTx, ReservationRow, ServiceRow, SlotRequest, VenueRow } from "./reservation-types";
import { sha256Hex } from "./sha256";
import { lockPlanner } from "./table-locks";
import { formatTime, isCalendarDate, toTimestamp } from "./time";
import { TURN_MINUTES_MAX, TURN_MINUTES_MIN, turnMinutes } from "./turn-times";

/** The most parties one plan may change, add or cancel. The check takes as many, so a plan that passes it is not refused for its length. */
export const PLAN_PARTIES = 500;

export const planDate = z.string().refine(isCalendarDate);
export const planTime = z.string().regex(TIME);
export const planPartySize = z.number().int().positive().max(2147483647);
export const planStay = z.number().int().min(TURN_MINUTES_MIN).max(TURN_MINUTES_MAX);
export const planTables = z.array(z.string().min(1)).refine((ids) => new Set(ids).size === ids.length);
export const planClientId = z.string().min(1).max(100);

const version = z.number().int().positive();
const change = z.strictObject({
  id: z.string().min(1),
  expectedVersion: version,
  partySize: planPartySize.optional(),
  tables: planTables.optional(),
  time: planTime.optional(),
  durationMinutes: planStay.optional(),
  /** The area the party asks for from now on; `""` for none. */
  zone: z.string().optional(),
});
const create = z.strictObject({
  clientId: planClientId,
  time: planTime,
  partySize: planPartySize,
  durationMinutes: planStay.optional(),
  tables: planTables,
  zone: z.string().optional(),
  guest: z.strictObject({ name: z.string().max(200).optional(), contact: z.string().max(320).optional() }).optional(),
  commentary: z.string().trim().max(COMMENTARY_MAX_LENGTH).optional(),
  /** The parties it was joined from, kept so the plan can take it apart again (ADR-0035). */
  // TODO(reservations): nothing checks that the member sizes add up to `partySize`. A create of 4 guests with members
  // of 1 and 1 is stored, and taking it apart later restores the wrong party. Refuse a mismatch here.
  joined: joinedSchema.optional(),
});

const distinct = (ids: string[]) => new Set(ids).size === ids.length;

export const seatingPlanSchema = z
  .strictObject({
    /** The day of the plan. Needed as soon as a time is set, because a time is a time of that day. */
    date: planDate.optional(),
    changes: z.array(change).max(PLAN_PARTIES).default([]),
    create: z.array(create).max(PLAN_PARTIES).default([]),
    /** `replaced`: its guests stay booked as part of another party of this plan, so nobody is told of a cancellation. */
    cancel: z.array(z.strictObject({ id: z.string().min(1), expectedVersion: version, replaced: z.literal(true).optional() })).max(PLAN_PARTIES).default([]),
  })
  .refine((plan) => plan.changes.length + plan.create.length + plan.cancel.length > 0)
  .refine((plan) => distinct([...plan.changes, ...plan.cancel].map((party) => party.id)))
  .refine((plan) => distinct(plan.create.map((party) => party.clientId)))
  .refine((plan) => plan.date !== undefined || (plan.create.length === 0 && plan.changes.every((c) => c.time === undefined)));

export type SeatingPlan = z.infer<typeof seatingPlanSchema>;

interface Written {
  id: string;
  version: number;
}
export type SeatingPlanResult =
  | {
      ok: true;
      /** `guestDetailsChanged`: the time or party size is different now, which is what a guest is told about (C85). */
      changed: (Written & { guestDetailsChanged: boolean })[];
      created: (Written & { clientId: string })[];
      cancelled: Written[];
    }
  /** `party`: the one the plan was refused for, when it is about one. */
  | { ok: false; code: ErrorCode; party?: PlanParty; details?: Record<string, unknown> };

type PlanParty = { id: string } | { clientId: string };
class PartyRefused extends ReservationError {
  constructor(
    code: ReservationError["code"],
    readonly party: PlanParty,
    details?: Record<string, unknown>,
  ) {
    super(code, details);
  }
}
/** Runs a rule for one party, so a refusal says which party it is about. */
async function forParty<T>(party: PlanParty, rule: () => T | Promise<T>): Promise<T> {
  try {
    return await rule();
  } catch (error) {
    throw error instanceof ReservationError ? new PartyRefused(error.code, party) : error;
  }
}

const KIND = "seating-plan:";
const digestOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/**
 * The id of a reservation the plan creates. It follows from the request, so a repeat of the same request names the
 * reservations the first one created without storing them anywhere else.
 */
function createdId(venueId: string, key: string, clientId: string): string {
  const hex = digestOf([venueId, key, clientId]);
  const variant = ((Number.parseInt(hex[16], 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function pgCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const e = error as { code?: string; cause?: unknown };
  return e.code ?? pgCode(e.cause);
}

type SortedChange = Omit<SeatingPlan["changes"][number], "tables"> & { tables: string[] | undefined };
type NewParty = SeatingPlan["create"][number] & { id: string };
type Cancel = SeatingPlan["cancel"][number];
type Changed = Written & { guestDetailsChanged: boolean };

/** The plan in a fixed order, and what it says before the transaction reads anything. */
interface PlanRequest {
  venueId: string;
  plan: SeatingPlan;
  key: string;
  by: { principal: string; origin: Origin | null };
  /** The digest that tells this plan's key from any other's. */
  kind: string;
  changes: SortedChange[];
  cancels: Cancel[];
  creates: NewParty[];
  created: (Written & { clientId: string })[];
  cancelled: Written[];
  /** A party as the caller named it: the id of a new one means nothing to them yet. */
  refOf: (party: { id: string }) => PlanParty;
}

/** The plan inside its transaction, once the venue is read. */
interface Placing extends PlanRequest {
  tx: DbTx;
  venue: VenueRow;
  serviceRows: ServiceRow[];
}

interface Arrival {
  party: NewParty;
  date: string;
  startsAt: Date;
  endsAt: Date;
  service: string;
}

interface Edit {
  id: string;
  tables: string[];
  partySize: number;
  startsAt: Date;
  endsAt: Date;
  service: string;
  zone: string;
  version: number;
  /** The time or the party size changed: the guest is told. */
  told: boolean;
  wrote: boolean;
  keeps: boolean;
}

function planRequest(venueId: string, plan: SeatingPlan, key: string, by: PlanRequest["by"]): PlanRequest {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const changes = plan.changes.map((c) => ({ ...c, tables: c.tables && [...c.tables].sort() })).sort(byId);
  const cancels = [...plan.cancel].sort(byId);
  const creates = plan.create
    .map((party) => ({ ...party, tables: [...party.tables].sort(), id: createdId(venueId, key, party.clientId) }))
    .sort(byId);
  const clientIds = new Map(creates.map(({ id, clientId }) => [id, clientId]));
  const refOf = ({ id }: { id: string }): PlanParty => {
    const clientId = clientIds.get(id);
    return clientId === undefined ? { id } : { clientId };
  };
  return {
    venueId, plan, key, by, changes, cancels, creates, refOf,
    kind: KIND + digestOf([plan.date ?? null, changes, creates, cancels]),
    created: creates.map(({ id, clientId }) => ({ id, clientId, version: 1 })),
    cancelled: cancels.map(({ id, expectedVersion }) => ({ id, version: expectedVersion + 1 })),
  };
}

function replayPlan(request: PlanRequest, priorKind: string): Changed[] {
  const { kind, changes } = request;
  // After the digest comes one digit per change: 0 wrote nothing, 1 wrote, 2 wrote something the guest is told.
  if (!priorKind.startsWith(`${kind}:`)) throw new ReservationError("invalid_request");
  const outcome = priorKind.slice(kind.length + 1);
  return changes.flatMap((c, i) =>
    outcome[i] === "0" ? [] : [{ id: c.id, version: c.expectedVersion + 1, guestDetailsChanged: outcome[i] === "2" }],
  );
}

async function openVenue(tx: DbTx, request: PlanRequest): Promise<Placing> {
  const { venueId, by, creates } = request;
  const venue = (await tx.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  if (!venue) throw new ReservationError("venue_not_found");
  // ADR-0030: with the venue's switch off, a key adds no reservation, through a plan either.
  const byKey = by.origin?.channel === "api" || by.origin?.channel === "mcp";
  if (creates.length && byKey && !venue.enabled) throw new ReservationError("venue_not_enabled");
  const serviceRows = await tx.select().from(services).where(eq(services.venueId, venueId));
  return { ...request, tx, venue, serviceRows };
}

/** The service a party's time falls in, held to the rules an ordinary staff booking meets. */
function serviceFor({ venue, serviceRows, by }: Placing, request: SlotRequest, startsAt: Date): string {
  const staff = madeByStaff(by.origin);
  const { service, reasons } = timeReasons(venue, serviceRows, request, startsAt, Date.now(), staff);
  reasons.push(...serviceReasons(service, request));
  if ((!service && !staff) || reasons.length) throw new ReservationError(reasons[0]?.code ?? "outside_hours");
  return service?.name ?? "";
}

async function planArrivals(p: Placing): Promise<Arrival[]> {
  const { venue, plan } = p;
  const { date } = plan;
  const arrivals: Arrival[] = [];
  for (const party of p.creates) {
    // The plan's schema asks for a date whenever it creates a party.
    if (date === undefined) throw new ReservationError("invalid_request");
    const startsAt = toTimestamp(date, party.time, venue.timezone);
    const minutes = party.durationMinutes ?? turnMinutes(venue.turnTimes, party.partySize);
    const request = { date, time: party.time, partySize: party.partySize, zone: party.zone ?? "", walkIn: false };
    const service = await forParty({ clientId: party.clientId }, () => serviceFor(p, request, startsAt));
    arrivals.push({ party, date, startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000), service });
  }
  return arrivals;
}

// Locks follow the order every other write takes them in: a guest, then a reservation, then the table planner. So
// the new parties are written first, and get their tables once the tables of the moved ones are clear.
async function writeArrivals({ tx, venue, by }: Placing, arrivals: Arrival[]): Promise<void> {
  for (const { party, date, startsAt, endsAt, service } of arrivals) {
    const input: CreateReservationInput = {
      date,
      time: party.time,
      partySize: party.partySize,
      zone: party.zone,
      guestName: party.guest?.name,
      guestContact: party.guest?.contact,
      commentary: party.commentary,
      joined: party.joined,
      bookedVia: by.principal,
      basis: "service",
      ownerPrincipal: by.principal,
    };
    const guest = await forParty({ clientId: party.clientId }, () => claimGuest(tx, venue, input, { startsAt, walkIn: false, openCap: null }));
    await insertReservation(tx, venue, input, {
      id: party.id, service, startsAt, endsAt, guestId: guest?.id ?? null, tableIds: [], walkIn: false,
    });
  }
}

/** Locks the parties the plan changes or cancels, each still as the plan read it. */
async function lockNamed({ tx, venueId, plan, changes, cancels }: Placing, ids: string[]): Promise<Map<string, ReservationRow>> {
  const current = ids.length
    ? await tx
        .select()
        .from(reservations)
        .where(and(eq(reservations.venueId, venueId), inArray(reservations.id, ids)))
        .orderBy(reservations.id)
        .for("update")
    : [];
  if (current.length !== ids.length) throw new ReservationError("reservation_not_found");
  const rows = new Map(current.map((row) => [row.id, row]));
  for (const party of [...changes, ...cancels]) {
    const row = rows.get(party.id);
    if (row === undefined) throw new ReservationError("reservation_not_found");
    if (row.version !== party.expectedVersion) throw new PartyRefused("reservation_changed", { id: party.id });
    if (!ACTIVE_STATUSES.includes(row.status)) throw new PartyRefused("invalid_transition", { id: party.id });
    if (plan.date !== undefined && row.date !== plan.date) throw new ReservationError("invalid_request");
  }
  return rows;
}

async function heldTables({ tx, venueId }: Placing, ids: string[]): Promise<Map<string, string[]>> {
  const held = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length) {
    const allocations = await tx
      .select({ id: tableAllocations.reservationId, tableId: tableAllocations.tableId })
      .from(tableAllocations)
      .where(and(eq(tableAllocations.venueId, venueId), inArray(tableAllocations.reservationId, ids)));
    for (const { id, tableId } of allocations) held.get(id)?.push(tableId);
  }
  return held;
}

/** What it keeps is not held against it: a party that sits, or one that only got smaller or shorter (ADR-0032). */
const keepsAll = (row: ReservationRow, timeChanged: boolean, partySize: number, endsAt: Date) =>
  row.status === "seated" || (!timeChanged && partySize <= row.partySize && endsAt <= row.endsAt);

/** The party asks for another area, or ends at another time. */
const placeChanged = (row: ReservationRow, zone: string, endsAt: Date) => zone !== row.zone || endsAt.getTime() !== row.endsAt.getTime();

async function editOf(p: Placing, c: SortedChange, row: ReservationRow, before: string[]): Promise<Edit> {
  const { venue } = p;
  const seats = c.tables ?? before;
  // TODO(reservations): a changed party size is written without touching `row.joined`, so a joined reservation edited by a
  // plan keeps member sizes that no longer sum to it. Update the members or refuse the change.
  const partySize = c.partySize ?? row.partySize;
  const time = c.time;
  const timeChanged = time !== undefined && time !== formatTime(row.startsAt, venue.timezone);
  const startsAt = timeChanged ? toTimestamp(row.date, time, venue.timezone) : row.startsAt;
  const stay = c.durationMinutes === undefined ? row.endsAt.getTime() - row.startsAt.getTime() : c.durationMinutes * 60_000;
  const endsAt = new Date(startsAt.getTime() + stay);
  const zone = c.zone ?? row.zone;
  const service = timeChanged
    ? await forParty({ id: c.id }, () => serviceFor(p, { date: row.date, time, partySize, zone, walkIn: false }, startsAt))
    : row.service;
  const told = timeChanged || partySize !== row.partySize;
  const moved = before.join("\0") !== seats.join("\0");
  const wrote = told || moved || placeChanged(row, zone, endsAt);
  if (wrote && row.status === "seated" && seats.length === 0) throw new PartyRefused("table_required", { id: c.id });
  return { id: c.id, tables: seats, partySize, startsAt, endsAt, service, zone, version: row.version + 1, told, wrote,
    keeps: !moved && keepsAll(row, timeChanged, partySize, endsAt),
  };
}

async function editsOf(p: Placing, rows: Map<string, ReservationRow>, held: Map<string, string[]>): Promise<Edit[]> {
  const edits: Edit[] = [];
  for (const c of p.changes) {
    const row = rows.get(c.id);
    const before = held.get(c.id);
    if (row === undefined || before === undefined) throw new ReservationError("reservation_not_found");
    edits.push(await editOf(p, c, row, before.sort()));
  }
  return edits;
}

/** Held until commit, so a table cannot be removed under the plan (ADR-0030). */
async function shareTables({ tx, venueId, creates }: Placing, writes: Edit[]): Promise<void> {
  const wanted = [...new Set([...writes, ...creates].flatMap((party) => party.tables))].sort();
  const catalog = wanted.length
    ? await tx
        .select({ id: tables.id })
        .from(tables)
        .where(and(eq(tables.venueId, venueId), inArray(tables.id, wanted)))
        .orderBy(tables.id)
        .for("share")
    : [];
  if (catalog.length !== wanted.length) throw new ReservationError("invalid_request");
}

/** Every party the plan gives tables is offered them by the layout on at its time, with seats enough. */
async function assertPlacedSeats(p: Placing, writes: Edit[], arrivals: Arrival[]): Promise<void> {
  const placed = [
    ...writes,
    ...arrivals.map(({ party, startsAt, endsAt }) => ({ ...party, startsAt, endsAt, keeps: false })),
  ].filter((party) => party.tables.length > 0);
  if (placed.length === 0) return;
  const from = new Date(Math.min(...placed.map((party) => party.startsAt.getTime())));
  const layout = await loadLayoutRoom(p.tx, p.venueId, p.venue.timezone, from);
  for (const party of placed) {
    const { tables: seats, startsAt, endsAt } = party;
    const offered = party.keeps ? heldSeats(layout, seats, startsAt, endsAt) : layout.seatsDuring(seats, startsAt, endsAt);
    if (offered === null) {
      throw new PartyRefused("table_unavailable", p.refOf(party), unavailableDetails(layout, layout.whyUnavailable(seats, startsAt, endsAt)));
    }
    if (offered < party.partySize) {
      throw new PartyRefused("party_size_too_large", p.refOf(party));
    }
  }
}

async function writePlan({ tx, venueId, cancels, cancelled }: Placing, writes: Edit[], arrivals: Arrival[]): Promise<void> {
  const cleared = [...writes, ...cancels].map((party) => party.id);
  if (cleared.length) {
    await tx
      .delete(tableAllocations)
      .where(and(eq(tableAllocations.venueId, venueId), inArray(tableAllocations.reservationId, cleared)));
  }
  for (const { id, version } of cancelled) {
    // TODO(reservations): `replaced` only decides the email (in the route); the row is plainly `cancelled`. Lists and
    // printouts show a party a join superseded as a real cancellation. Store that it was replaced and by which party.
    await tx.update(reservations).set({ status: "cancelled", version }).where(eq(reservations.id, id));
    await tx.insert(tombstones).values({ reservationId: id, venueId, hash: await sha256Hex(id) }).onConflictDoNothing();
  }
  for (const { id, partySize, startsAt, endsAt, service, zone, version } of writes) {
    await tx.update(reservations).set({ partySize, startsAt, endsAt, service, zone, version }).where(eq(reservations.id, id));
  }
  const seated = [...writes, ...arrivals.map(({ party, startsAt, endsAt }) => ({ id: party.id, tables: party.tables, startsAt, endsAt }))];
  const allocations = seated.flatMap(({ id, tables: seats, startsAt, endsAt }) =>
    seats.map((tableId) => ({ reservationId: id, venueId, tableId, startsAt, endsAt })),
  );
  if (allocations.length) await tx.insert(tableAllocations).values(allocations);
}

// Last, with every party of the plan in its place, so the answer does not depend on the order they were written. A
// signed-in member may save parties that still need a table, whatever the ceiling: the restaurant decides (ADR-0035).
async function assertOverbookRoom(p: Placing, writes: Edit[], arrivals: Arrival[]): Promise<void> {
  if (madeByStaff(p.by.origin)) return;
  const unseated = [
    ...writes.filter((edit) => edit.tables.length === 0),
    ...arrivals.filter(({ party }) => party.tables.length === 0).map(({ party, ...times }) => ({ ...times, id: party.id, partySize: party.partySize })),
  ];
  for (const party of unseated) {
    if (!(await hasOverbookRoom(p.tx, p.venue, party.startsAt, party.endsAt, party.partySize, { lock: true, exceptId: party.id }))) {
      throw new PartyRefused("no_suitable_table", p.refOf(party));
    }
  }
}

/** One digit per change for the stored key: 0 wrote nothing, 1 wrote, 2 wrote something the guest is told. */
function outcomeDigit(edit: Edit): string {
  if (!edit.wrote) return "0";
  return edit.told ? "2" : "1";
}

async function recordPlan(p: Placing, edits: Edit[], writes: Edit[]): Promise<void> {
  const { tx, venueId, key, kind, created, cancelled } = p;
  const outcome = edits.map(outcomeDigit).join("");
  const first = edits[0] ? { id: edits[0].id, version: edits[0].version } : (created[0] ?? cancelled[0]);
  await tx
    .insert(idempotencyKeys)
    .values({ key, venueId, reservationId: first.id, kind: `${kind}:${outcome}`, version: first.version });
  const { origin } = p.by;
  await appendEvents(tx, venueId, [
    ...writes.map(({ id, version }) => ({ type: "modified" as const, reservationId: id, version, origin })),
    ...created.map(({ id, version }) => ({ type: "created" as const, reservationId: id, version, origin })),
    ...cancelled.map(({ id, version }) => ({ type: "cancelled" as const, reservationId: id, version, origin })),
  ]);
}

async function applyInTx(tx: DbTx, request: PlanRequest): Promise<Changed[]> {
  const prior = await claimKey(tx, request.venueId, request.key);
  if (prior) return replayPlan(request, prior.kind);
  const p = await openVenue(tx, request);
  const arrivals = await planArrivals(p);
  await writeArrivals(p, arrivals);
  const ids = [...p.changes, ...p.cancels].map((party) => party.id).sort();
  const rows = await lockNamed(p, ids);
  const edits = await editsOf(p, rows, await heldTables(p, ids));
  const writes = edits.filter((edit) => edit.wrote);
  await lockPlanner(tx, p.venueId);
  await shareTables(p, writes);
  await assertPlacedSeats(p, writes, arrivals);
  await writePlan(p, writes, arrivals);
  await assertOverbookRoom(p, writes, arrivals);
  await recordPlan(p, edits, writes);
  return writes.map(({ id, version, told }) => ({ id, version, guestDetailsChanged: told }));
}

/**
 * Makes a whole plan real in one transaction, or none of it. Every allocation that moves is cleared before any is
 * written, so two parties can swap tables although neither move is possible alone. The exclusion constraint also
 * checks every booking the plan did not name, whatever its date, and concurrent writes.
 */
export async function applySeatingPlan(
  db: Db,
  venueId: string,
  plan: SeatingPlan,
  key: string,
  by: { principal: string; origin: Origin | null },
): Promise<SeatingPlanResult> {
  const request = planRequest(venueId, plan, key, by);
  try {
    const changed = await db.transaction((tx) => applyInTx(tx, request));
    return { ok: true, changed, created: request.created, cancelled: request.cancelled };
  } catch (error) {
    if (error instanceof PartyRefused) return { ok: false, code: error.code, party: error.party, details: error.details };
    if (error instanceof ReservationError) return { ok: false, code: error.code };
    const code = pgCode(error);
    if (code === "23P01") return { ok: false, code: "slot_taken" };
    if (code === "40P01" || code === "40001") return { ok: false, code: "reservation_changed" };
    throw error;
  }
}
