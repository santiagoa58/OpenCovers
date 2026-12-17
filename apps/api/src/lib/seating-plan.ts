import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { idempotencyKeys, reservations, services, tableAllocations, tables, tombstones, venues } from "../db/schema";
import { COMMENTARY_MAX_LENGTH } from "./commentary";
import type { ErrorCode } from "./errors";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import { heldSeats, loadLayoutRoom, unavailableDetails } from "./layouts";
import type { Origin } from "./origin";
import {
  ACTIVE_STATUSES,
  claimGuest,
  hasOverbookRoom,
  insertReservation,
  ReservationError,
  serviceReasons,
  sha256Hex,
  TIME,
  timeReasons,
  type CreateReservationInput,
  type Db,
  type SlotRequest,
} from "./reservations";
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
});

const distinct = (ids: string[]) => new Set(ids).size === ids.length;

export const seatingPlanSchema = z
  .strictObject({
    /** The day of the plan. Needed as soon as a time is set, because a time is a time of that day. */
    date: planDate.optional(),
    changes: z.array(change).max(PLAN_PARTIES).default([]),
    create: z.array(create).max(PLAN_PARTIES).default([]),
    cancel: z.array(z.strictObject({ id: z.string().min(1), expectedVersion: version })).max(PLAN_PARTIES).default([]),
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
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const changes = plan.changes.map((c) => ({ ...c, tables: c.tables && [...c.tables].sort() })).sort(byId);
  const cancels = [...plan.cancel].sort(byId);
  const creates = plan.create
    .map((party) => ({ ...party, tables: [...party.tables].sort(), id: createdId(venueId, key, party.clientId) }))
    .sort(byId);
  const clientIds = new Map(creates.map(({ id, clientId }) => [id, clientId]));
  /** A party as the caller named it: the id of a new one means nothing to them yet. */
  const refOf = ({ id }: { id: string }): PlanParty => {
    const clientId = clientIds.get(id);
    return clientId === undefined ? { id } : { clientId };
  };
  const kind = KIND + digestOf([plan.date ?? null, changes, creates, cancels]);
  const created = creates.map(({ id, clientId }) => ({ id, clientId, version: 1 }));
  const cancelled = cancels.map(({ id, expectedVersion }) => ({ id, version: expectedVersion + 1 }));

  try {
    const changed = await db.transaction(async (tx) => {
      const prior = await claimKey(tx, venueId, key);
      if (prior) {
        // After the digest comes one digit per change: 0 wrote nothing, 1 wrote, 2 wrote something the guest is told.
        if (!prior.kind.startsWith(`${kind}:`)) throw new ReservationError("invalid_request");
        const outcome = prior.kind.slice(kind.length + 1);
        return changes.flatMap((c, i) =>
          outcome[i] === "0" ? [] : [{ id: c.id, version: c.expectedVersion + 1, guestDetailsChanged: outcome[i] === "2" }],
        );
      }
      const venue = (await tx.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
      if (!venue) throw new ReservationError("venue_not_found");
      // ADR-0030: with the venue's switch off, a key adds no reservation, through a plan either.
      const byKey = by.origin?.channel === "api" || by.origin?.channel === "mcp";
      if (creates.length && byKey && !venue.enabled) throw new ReservationError("venue_not_enabled");

      const serviceRows = await tx.select().from(services).where(eq(services.venueId, venueId));
      /** The service a party's time falls in, held to the rules an ordinary staff booking meets. */
      const serviceFor = (request: SlotRequest, startsAt: Date) => {
        const { service, reasons } = timeReasons(venue, serviceRows, request, startsAt, Date.now());
        reasons.push(...serviceReasons(service, request));
        if (!service || reasons.length) throw new ReservationError(reasons[0]?.code ?? "outside_hours");
        return service.name;
      };

      const arrivals = [];
      for (const party of creates) {
        const startsAt = toTimestamp(plan.date!, party.time, venue.timezone);
        const minutes = party.durationMinutes ?? turnMinutes(venue.turnTimes, party.partySize);
        const request = { date: plan.date!, time: party.time, partySize: party.partySize, zone: party.zone ?? "", walkIn: false };
        const service = await forParty({ clientId: party.clientId }, () => serviceFor(request, startsAt));
        arrivals.push({ party, startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000), service });
      }

      // Locks follow the order every other write takes them in: a guest, then a reservation, then the table planner. So
      // the new parties are written first, and get their tables once the tables of the moved ones are clear.
      for (const { party, startsAt, endsAt, service } of arrivals) {
        const input: CreateReservationInput = {
          date: plan.date!,
          time: party.time,
          partySize: party.partySize,
          zone: party.zone,
          guestName: party.guest?.name,
          guestContact: party.guest?.contact,
          commentary: party.commentary,
          bookedVia: by.principal,
          basis: "service",
          ownerPrincipal: by.principal,
        };
        const guest = await forParty({ clientId: party.clientId }, () => claimGuest(tx, venue, input, { startsAt, walkIn: false, openCap: null }));
        await insertReservation(tx, venue, input, {
          id: party.id, service, startsAt, endsAt, guestId: guest?.id ?? null, tableIds: [], walkIn: false,
        });
      }

      const ids = [...changes, ...cancels].map((party) => party.id).sort();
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
        const row = rows.get(party.id)!;
        if (row.version !== party.expectedVersion) throw new PartyRefused("reservation_changed", { id: party.id });
        if (!ACTIVE_STATUSES.includes(row.status)) throw new PartyRefused("invalid_transition", { id: party.id });
        if (plan.date !== undefined && row.date !== plan.date) throw new ReservationError("invalid_request");
      }

      const held = new Map<string, string[]>(ids.map((id) => [id, []]));
      if (ids.length) {
        const allocations = await tx
          .select({ id: tableAllocations.reservationId, tableId: tableAllocations.tableId })
          .from(tableAllocations)
          .where(and(eq(tableAllocations.venueId, venueId), inArray(tableAllocations.reservationId, ids)));
        for (const { id, tableId } of allocations) held.get(id)!.push(tableId);
      }
      const edits = [];
      for (const c of changes) {
        const row = rows.get(c.id)!;
        const before = held.get(c.id)!.sort();
        const seats = c.tables ?? before;
        const partySize = c.partySize ?? row.partySize;
        const timeChanged = c.time !== undefined && c.time !== formatTime(row.startsAt, venue.timezone);
        const startsAt = timeChanged ? toTimestamp(row.date, c.time!, venue.timezone) : row.startsAt;
        const stay = c.durationMinutes === undefined ? row.endsAt.getTime() - row.startsAt.getTime() : c.durationMinutes * 60_000;
        const endsAt = new Date(startsAt.getTime() + stay);
        const service = timeChanged
          ? await forParty({ id: c.id }, () => serviceFor({ date: row.date, time: c.time!, partySize, zone: row.zone, walkIn: false }, startsAt))
          : row.service;
        const told = timeChanged || partySize !== row.partySize;
        const moved = before.join("\0") !== seats.join("\0");
        const wrote = told || moved || endsAt.getTime() !== row.endsAt.getTime();
        if (wrote && row.status === "seated" && seats.length === 0) throw new PartyRefused("table_required", { id: c.id });
        edits.push({ id: c.id, tables: seats, partySize, startsAt, endsAt, service, version: row.version + 1, told, wrote,
          // What it keeps is not held against it: a party that sits, or one that only got smaller or shorter (ADR-0032).
          keeps: !moved && (row.status === "seated" || (!timeChanged && partySize <= row.partySize && endsAt <= row.endsAt)),
        });
      }
      const writes = edits.filter((edit) => edit.wrote);
      await lockPlanner(tx, venueId);
      // Held until commit, so a table cannot be removed under the plan (ADR-0030).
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
      const placed = [
        ...writes,
        ...arrivals.map(({ party, startsAt, endsAt }) => ({ ...party, startsAt, endsAt, keeps: false })),
      ].filter((party) => party.tables.length > 0);
      const from = new Date(Math.min(...placed.map((party) => party.startsAt.getTime())));
      const layout = placed.length ? await loadLayoutRoom(tx, venueId, venue.timezone, from) : null;
      for (const party of placed) {
        const { tables: seats, startsAt, endsAt } = party;
        const offered = party.keeps ? heldSeats(layout!, seats, startsAt, endsAt) : layout!.seatsDuring(seats, startsAt, endsAt);
        if (offered === null) {
          throw new PartyRefused("table_unavailable", refOf(party), unavailableDetails(layout!, layout!.whyUnavailable(seats, startsAt, endsAt)));
        }
        if (offered < party.partySize) {
          throw new PartyRefused("party_size_too_large", refOf(party));
        }
      }

      const cleared = [...writes, ...cancels].map((party) => party.id);
      if (cleared.length) {
        await tx
          .delete(tableAllocations)
          .where(and(eq(tableAllocations.venueId, venueId), inArray(tableAllocations.reservationId, cleared)));
      }
      for (const { id, version } of cancelled) {
        await tx.update(reservations).set({ status: "cancelled", version }).where(eq(reservations.id, id));
        await tx.insert(tombstones).values({ reservationId: id, venueId, hash: await sha256Hex(id) }).onConflictDoNothing();
      }
      for (const { id, partySize, startsAt, endsAt, service, version } of writes) {
        await tx.update(reservations).set({ partySize, startsAt, endsAt, service, version }).where(eq(reservations.id, id));
      }
      const seated = [...writes, ...arrivals.map(({ party, startsAt, endsAt }) => ({ id: party.id, tables: party.tables, startsAt, endsAt }))];
      const allocations = seated.flatMap(({ id, tables: seats, startsAt, endsAt }) =>
        seats.map((tableId) => ({ reservationId: id, venueId, tableId, startsAt, endsAt })),
      );
      if (allocations.length) await tx.insert(tableAllocations).values(allocations);
      // Last, with every party of the plan in its place, so the answer does not depend on the order they were written.
      const unseated = [
        ...writes.filter((edit) => edit.tables.length === 0),
        ...arrivals.filter(({ party }) => party.tables.length === 0).map(({ party, ...times }) => ({ ...times, id: party.id, partySize: party.partySize })),
      ];
      for (const party of unseated) {
        if (!(await hasOverbookRoom(tx, venue, party.startsAt, party.endsAt, party.partySize, { lock: true, exceptId: party.id }))) {
          throw new PartyRefused("no_suitable_table", refOf(party));
        }
      }

      const outcome = edits.map((edit) => (edit.wrote ? (edit.told ? "2" : "1") : "0")).join("");
      const first = edits[0] ? { id: edits[0].id, version: edits[0].version } : (created[0] ?? cancelled[0]);
      await tx
        .insert(idempotencyKeys)
        .values({ key, venueId, reservationId: first.id, kind: `${kind}:${outcome}`, version: first.version });
      const { origin } = by;
      await appendEvents(tx, venueId, [
        ...writes.map(({ id, version }) => ({ type: "modified" as const, reservationId: id, version, origin })),
        ...created.map(({ id, version }) => ({ type: "created" as const, reservationId: id, version, origin })),
        ...cancelled.map(({ id, version }) => ({ type: "cancelled" as const, reservationId: id, version, origin })),
      ]);
      return writes.map(({ id, version, told }) => ({ id, version, guestDetailsChanged: told }));
    });
    return { ok: true, changed, created, cancelled };
  } catch (error) {
    if (error instanceof PartyRefused) return { ok: false, code: error.code, party: error.party, details: error.details };
    if (error instanceof ReservationError) return { ok: false, code: error.code };
    const code = pgCode(error);
    if (code === "23P01") return { ok: false, code: "slot_taken" };
    if (code === "40P01" || code === "40001") return { ok: false, code: "reservation_changed" };
    throw error;
  }
}
