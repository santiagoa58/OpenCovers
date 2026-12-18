import { and, eq } from "drizzle-orm";
import { idempotencyKeys, reservations, services, tableAllocations } from "../db/schema";
import { normalizeCommentary } from "./commentary";
import { consentColumns } from "./consent";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import { heldSeats, loadLayoutRoom } from "./layouts";
import { ratingColumns } from "./rating";
import { reconfirmationColumns } from "./reconfirmation";
import { madeByStaff } from "./origin";
import { applyChannel, servicesOf, venueOf } from "./reservation-channel";
import { ReservationError, replanOnConflict, writeFailure } from "./reservation-errors";
import { assertChangeable, assertReplay, lockForGuest, lockReservation } from "./reservation-guards";
import { serviceReasons, TIME, timeReasons } from "./reservation-rules";
import { ACTIVE_STATUSES, MODIFIABLE_STATUSES } from "./reservation-statuses";
import { hasOverbookRoom, heldTableIds, namedSeats, tableReasons } from "./reservation-tables";
import type {
  Db,
  DbTx,
  ModifyReservationInput,
  OnlineRules,
  ReservationRow,
  SlotRequest,
  VenueRow,
  WriteResult,
} from "./reservation-types";
import { lockPlanner, tablesExist } from "./table-locks";
import { formatTime, isCalendarDate, toTimestamp } from "./time";

type GuestWrite = NonNullable<ModifyReservationInput["selfService"]>;

/**
 * The tables a guest's new party size needs: undefined when the tables held still seat it, otherwise a free
 * combination at the same time. The online party limits apply and the overbooking ceiling never does.
 */
async function guestTables(tx: DbTx, venueId: string, current: ReservationRow, partySize: number, rules: OnlineRules) {
  const venue = await venueOf(tx, venueId);
  const own = await tx
    .select()
    .from(services)
    .where(and(eq(services.venueId, venueId), eq(services.name, current.service)));
  const [service] = applyChannel(venue, own, { kind: "public", rules: { ...rules, services: null, weekdays: null } }).serviceRows;
  const min = service?.minPartySize ?? rules.minPartySize;
  const max = service?.maxPartySize ?? rules.maxPartySize;
  if (partySize < min) throw new ReservationError("party_size_too_small");
  if (partySize > max) throw new ReservationError("party_size_too_large");
  const held = await heldTableIds(tx, current.id);
  await lockPlanner(tx, venueId);
  const layout = await loadLayoutRoom(tx, venueId, venue.timezone, current.startsAt);
  if (held.length > 0 && heldSeats(layout, held, current.startsAt, current.endsAt) >= partySize) return undefined;
  const fit = await tableReasons(tx, venue, current.startsAt, current.endsAt, partySize, current.zone, current.id);
  if (!fit.ok) throw new ReservationError("no_suitable_table");
  return fit.tableIds;
}

function validModifyInput(input: ModifyReservationInput): boolean {
  if (input.date !== undefined && !isCalendarDate(input.date)) return false;
  if (input.time !== undefined && !TIME.test(input.time)) return false;
  if (input.partySize !== undefined && (!Number.isInteger(input.partySize) || input.partySize < 1)) return false;
  if (input.guestName !== undefined && (typeof input.guestName !== "string" || input.guestName.trim().length > 200)) return false;
  // Guest self-service links cannot change a person's identity or move their booking.
  const movesOrRenames = input.date !== undefined || input.time !== undefined || input.guestName !== undefined;
  return !(input.selfService && movesOrRenames);
}

/** Where and when the reservation is after the change. */
interface Schedule {
  changed: boolean;
  date: string;
  service: string;
  startsAt: Date;
  endsAt: Date;
}

async function scheduleOf(tx: DbTx, venue: VenueRow, current: ReservationRow, input: ModifyReservationInput): Promise<Schedule> {
  const date = input.date ?? current.date;
  const currentTime = formatTime(current.startsAt, venue.timezone);
  const time = input.time ?? currentTime;
  if (date === current.date && time === currentTime) {
    return { changed: false, date, service: current.service, startsAt: current.startsAt, endsAt: current.endsAt };
  }
  if (!ACTIVE_STATUSES.includes(current.status)) throw new ReservationError("invalid_transition");
  const slot: SlotRequest = {
    date, time,
    partySize: input.partySize ?? current.partySize,
    zone: current.zone, walkIn: false,
  };
  const startsAt = toTimestamp(date, time, venue.timezone);
  const endsAt = new Date(startsAt.getTime() + (current.endsAt.getTime() - current.startsAt.getTime()));
  const serviceRows = await servicesOf(tx, venue.id);
  // A guest's own change keeps to the opening hours; a staff one does not (ADR-0033).
  const staff = input.selfService === undefined && madeByStaff(input.origin);
  const { service, reasons } = timeReasons(venue, serviceRows, slot, startsAt, Date.now(), staff);
  reasons.push(...serviceReasons(service, slot));
  if ((!service && !staff) || reasons.length) throw new ReservationError(reasons[0]?.code ?? "outside_hours");
  return { changed: true, date, service: service?.name ?? "", startsAt, endsAt };
}

/** Whether `tableIds`, when given, differ from the tables the reservation holds. */
async function tablesDiffer(tx: DbTx, venueId: string, id: string, tableIds: string[] | undefined): Promise<boolean> {
  if (tableIds === undefined) return false;
  // Before the rows of the tables, the order every writer that takes both follows.
  await lockPlanner(tx, venueId);
  // Explicit table ids must be distinct tables of this venue (venue isolation: another venue's id is unknown).
  if (new Set(tableIds).size !== tableIds.length || !(await tablesExist(tx, venueId, tableIds))) {
    throw new ReservationError("invalid_request");
  }
  const currentIds = (await heldTableIds(tx, id)).sort();
  const nextIds = [...tableIds].sort();
  return currentIds.length !== nextIds.length || currentIds.some((v, i) => v !== nextIds[i]);
}

/** What the change does to the party's place in the room. */
interface Placement {
  partyChanged: boolean;
  tablesChanged: boolean;
  tableIds: string[] | undefined;
  schedule: Schedule;
  partySize: number;
  guest: GuestWrite | undefined;
}

/** The party still has seats after the change: at the tables it keeps or names, or in the overbooking allowance. */
async function assertSeats(tx: DbTx, venue: VenueRow, current: ReservationRow, placement: Placement) {
  const { tableIds, tablesChanged, schedule, partySize, guest } = placement;
  const assigned = tableIds ?? (await heldTableIds(tx, current.id));
  if (assigned.length === 0) {
    const room = await hasOverbookRoom(tx, venue, schedule.startsAt, schedule.endsAt, partySize, { lock: true, exceptId: current.id });
    if (!room) throw new ReservationError("no_suitable_table");
    return;
  }
  // A move in time or a larger party keeps the tables it has, so they must still be there (ADR-0030).
  await lockPlanner(tx, venue.id);
  if (tableIds === undefined && !(await tablesExist(tx, venue.id, assigned))) {
    throw new ReservationError("table_required");
  }
  // A party that already sits stays at its tables, whatever the layout (ADR-0032). So does one whose guest
  // changes it: it keeps them as long as they seat it, and no guest is told about layouts.
  const keepsTables = !tablesChanged && (current.status === "seated" || guest !== undefined);
  const seats = keepsTables
    ? heldSeats(await loadLayoutRoom(tx, venue.id, venue.timezone, schedule.startsAt), assigned, schedule.startsAt, schedule.endsAt)
    : await namedSeats(tx, venue, assigned, schedule.startsAt, schedule.endsAt);
  if (seats < partySize) throw new ReservationError("party_size_too_large");
}

async function assertPlacement(tx: DbTx, venue: VenueRow, current: ReservationRow, placement: Placement) {
  const { partyChanged, tablesChanged, tableIds, schedule } = placement;
  if ((partyChanged || tablesChanged || schedule.changed) && !ACTIVE_STATUSES.includes(current.status)) {
    throw new ReservationError("invalid_transition");
  }
  const grows = partyChanged && placement.partySize > current.partySize;
  if (tablesChanged && current.status === "seated" && tableIds?.length === 0) {
    throw new ReservationError("table_required");
  }
  if (tablesChanged || grows || schedule.changed) await assertSeats(tx, venue, current, placement);
}

/** The details a change touches besides the party's place. */
interface DetailChanges {
  name: boolean;
  consent: boolean;
  rating: boolean;
  commentary: boolean;
  reconfirmation: boolean;
}

function detailChanges(current: ReservationRow, input: ModifyReservationInput, commentary: string | undefined): DetailChanges {
  return {
    name: input.guestName !== undefined && input.guestName.trim() !== current.guestName,
    consent: input.consent !== undefined && input.consent !== current.consent,
    rating: input.rating !== undefined && input.rating !== current.rating,
    commentary: commentary !== undefined && commentary !== current.commentary,
    reconfirmation: input.reconfirmation !== undefined && input.reconfirmation !== current.reconfirmation,
  };
}

function assertDetailsChangeable(current: ReservationRow, details: DetailChanges) {
  const any = details.name || details.consent || details.rating || details.commentary || details.reconfirmation;
  if (any && current.erased) throw new ReservationError("invalid_request");
  if (details.reconfirmation && current.status !== "booked") throw new ReservationError("invalid_transition");
}

/** Everything a modify writes, once every check passed. */
interface Modification {
  venueId: string;
  id: string;
  key: string;
  input: ModifyReservationInput;
  current: ReservationRow;
  placement: Placement;
  details: DetailChanges;
  commentary: string | undefined;
}

function changedColumns({ input, placement, details, commentary }: Modification, version: number) {
  const { schedule } = placement;
  return {
    version,
    // TODO(reservations): the party size changes but `joined.members` sizes do not. A joined reservation changed from 4 to
    // 3 still holds members summing to 4, and taking it apart restores stale sizes. Update or refuse when it has `joined`.
    ...(placement.partyChanged ? { partySize: placement.partySize } : {}),
    ...(details.name && input.guestName !== undefined ? { guestName: input.guestName.trim() } : {}),
    ...(schedule.changed ? {
      date: schedule.date, service: schedule.service, startsAt: schedule.startsAt, endsAt: schedule.endsAt,
    } : {}),
    ...(details.consent && input.consent !== undefined ? consentColumns(input.consent) : {}),
    ...(details.rating && input.rating !== undefined ? ratingColumns(input.rating) : {}),
    ...(details.commentary ? { commentary } : {}),
    ...(details.reconfirmation && input.reconfirmation !== undefined ? reconfirmationColumns(input.reconfirmation) : {}),
  };
}

async function moveAllocations(tx: DbTx, { venueId, id, placement }: Modification) {
  const { schedule } = placement;
  if (placement.tablesChanged) {
    await tx.delete(tableAllocations).where(eq(tableAllocations.reservationId, id));
    for (const tableId of placement.tableIds ?? []) {
      await tx.insert(tableAllocations).values({
        reservationId: id, venueId, tableId,
        startsAt: schedule.startsAt, endsAt: schedule.endsAt,
      });
    }
  } else if (schedule.changed) {
    await tx.update(tableAllocations)
      .set({ startsAt: schedule.startsAt, endsAt: schedule.endsAt })
      .where(eq(tableAllocations.reservationId, id));
  }
}

async function writeModification(tx: DbTx, change: Modification) {
  const { venueId, id, key, current, placement } = change;
  const nextVersion = current.version + 1;
  await tx.update(reservations).set(changedColumns(change, nextVersion)).where(eq(reservations.id, id));
  await moveAllocations(tx, change);
  await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "modify", version: nextVersion });
  await appendEvents(tx, venueId, [{ type: "modified", reservationId: id, version: nextVersion, origin: change.input.origin }]);
  return { version: nextVersion, guestDetailsChanged: placement.partyChanged || placement.schedule.changed };
}

async function lockModifiable(tx: DbTx, venueId: string, id: string, guest: GuestWrite | undefined) {
  const current = await lockReservation(tx, venueId, id);
  if (guest) {
    assertChangeable(current, guest);
    if (current.version !== guest.version) throw new ReservationError("reservation_changed");
  }
  if (!MODIFIABLE_STATUSES.includes(current.status)) {
    throw new ReservationError("invalid_transition");
  }
  return current;
}

async function placementOf(tx: DbTx, venue: VenueRow, current: ReservationRow, input: ModifyReservationInput): Promise<Placement> {
  const guest = input.selfService;
  const schedule = await scheduleOf(tx, venue, current, input);
  const partyChanged = input.partySize !== undefined && input.partySize !== current.partySize;
  const partySize = input.partySize ?? current.partySize;
  const tableIds =
    guest && partyChanged ? await guestTables(tx, venue.id, current, partySize, guest.rules) : input.tableIds;
  const tablesChanged = await tablesDiffer(tx, venue.id, current.id, tableIds);
  return { partyChanged, tablesChanged, tableIds, schedule, partySize, guest };
}

async function applyModify(tx: DbTx, venueId: string, id: string, input: ModifyReservationInput, key: string) {
  const guest = input.selfService;
  const existing = await claimKey(tx, venueId, key);
  if (guest) await lockForGuest(tx, venueId, id, guest.linkId);
  if (existing) {
    assertReplay(existing, "modify", id);
    // What the first attempt changed is not stored, so a repeat goes by what it asked for. Emails are sent once per version.
    return {
      version: existing.version,
      guestDetailsChanged: input.date !== undefined || input.time !== undefined || input.partySize !== undefined,
    };
  }
  const current = await lockModifiable(tx, venueId, id, guest);
  const venue = await venueOf(tx, venueId);
  const placement = await placementOf(tx, venue, current, input);
  await assertPlacement(tx, venue, current, placement);
  const commentary = input.commentary === undefined ? undefined : normalizeCommentary(input.commentary);
  const details = detailChanges(current, input, commentary);
  assertDetailsChangeable(current, details);
  const moved = placement.partyChanged || placement.tablesChanged || placement.schedule.changed;
  const detailed = details.name || details.consent || details.rating || details.commentary || details.reconfirmation;
  if (!moved && !detailed) return { version: current.version, guestDetailsChanged: false };
  return writeModification(tx, { venueId, id, key, input, current, placement, details, commentary });
}

export async function modifyReservation(
  db: Db,
  venueId: string,
  id: string,
  input: ModifyReservationInput,
  key: string,
): Promise<WriteResult> {
  const guest = input.selfService;
  if (!validModifyInput(input)) return { ok: false, code: "invalid_request" };
  try {
    const written = await replanOnConflict(guest !== undefined, () => db.transaction((tx) => applyModify(tx, venueId, id, input, key)));
    return { ok: true, id, ...written };
  } catch (error) {
    // A guest's party never uses the ceiling, so a table taken by a concurrent write leaves no fitting table.
    return writeFailure(error, guest ? "no_suitable_table" : "slot_taken");
  }
}
