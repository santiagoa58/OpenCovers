import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { appRequests } from "./app-change-rows";
import { api, ApiError, type PlanApply, type Reservation, type Role, type Service, type Table, type VenueConfig } from "@/lib/api";
import { todayIso } from "@/lib/date";
import type { OnlineBookingUpdate } from "@/lib/online-booking";
import type { ProfileUpdate } from "@/lib/public-profile";
import { currentLocale, t, type MessageKey } from "@/i18n";

/** The tools that change something. The server asks for approval for each of their calls (ADR-0027). */
export const WRITE_TOOLS = [
  "createReservation",
  "modifyReservation",
  "setReservationStatus",
  "cancelReservation",
  "addWalkIn",
  "addToWaitlist",
  "seatFromWaitlist",
  "removeFromWaitlist",
  "changeManyReservations",
  "changeReservations",
  "saveOpeningHours",
  "removeOpeningHours",
  "saveTable",
  "addTables",
  "removeTable",
  "updateBookingRules",
  "updateOnlineBooking",
  "updatePublicProfile",
  "changeMemberRole",
  "removeMember",
  "changeApp",
  "switchLayout",
  "saveLayout",
  "removeLayout",
  "takeBackLayout",
] as const;

export type WriteTool = (typeof WRITE_TOOLS)[number];

/** One tool call of the conversation, read out of the SDK's message part. */
export interface ToolCall {
  id: string;
  name: string;
  state: string;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  approvalId?: string;
  approved?: boolean;
  errorText?: string;
}

/**
 * What the model is told of a change whose approval was sent and whose answer never came, once the person has moved
 * on. It also marks the call, so the card says the same. Not shown to the person.
 */
export const OUTCOME_UNKNOWN = "The person approved this change, but its answer was lost. It may or may not have been applied. Look it up before saying or doing anything about it."; // i18n-ok

/**
 * Where a proposed change stands: `draft` (still arriving), `pending` (waiting for the person), `queued` (approved,
 * not yet run), `dismissed`, `applied`, `undone`, `failed`, or `unknown` (approved, and its answer was lost).
 */
export type ChangePhase = "draft" | "pending" | "queued" | "dismissed" | "applied" | "undone" | "failed" | "unknown";

type Part = UIMessage["parts"][number];

export function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function toToolCall(part: Part): ToolCall | null {
  if (!isToolUIPart(part)) return null;
  const approval = "approval" in part ? part.approval : undefined;
  return {
    id: part.toolCallId,
    name: getToolName(part),
    state: part.state,
    input: record(part.input),
    output: part.state === "output-available" ? record(part.output) : null,
    approvalId: approval?.id,
    approved: approval?.approved,
    errorText: part.state === "output-error" ? part.errorText : undefined,
  };
}

export function isWrite(call: ToolCall): boolean {
  return (WRITE_TOOLS as readonly string[]).includes(call.name);
}

export function changePhase(call: ToolCall): ChangePhase {
  switch (call.state) {
    case "approval-requested":
      return "pending";
    case "approval-responded":
      return call.approved ? "queued" : "dismissed";
    case "output-denied":
      return "dismissed";
    case "output-available":
      if (call.output?.ok !== true) return "failed";
      return call.output.undone === true ? "undone" : "applied";
    case "output-error":
      return call.errorText === OUTCOME_UNKNOWN ? "unknown" : "failed";
    default:
      return "draft";
  }
}

/** Every proposed change of the conversation, oldest first. */
export function changesOf(messages: UIMessage[]): ToolCall[] {
  return messages.flatMap((message) =>
    message.role === "assistant" ? message.parts.map(toToolCall).filter((call): call is ToolCall => call !== null && isWrite(call)) : [],
  );
}

export const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
export const count = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
export const names = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : undefined;

/** The reservation a change is about, when it is about an existing one. */
export function reservationIdOf(call: ToolCall): string | undefined {
  return call.name === "modifyReservation" || call.name === "setReservationStatus" || call.name === "cancelReservation"
    ? text(call.input.reservationId)
    : undefined;
}

/** The assistant names a table by its id or by its name; the server accepts both, and so does the preview. */
export function tableId(value: string, tables: Table[]): string {
  if (tables.some((table) => table.id === value)) return value;
  const wanted = value.trim().toLowerCase();
  return tables.find((table) => table.name.trim().toLowerCase() === wanted)?.id ?? value;
}

export function tableNames(values: string[] | undefined, tables: Table[]): string[] {
  return (values ?? []).map((value) => {
    const id = tableId(value, tables);
    return tables.find((table) => table.id === id)?.name ?? value;
  });
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

export type ChangeKind =
  | "modify"
  | "move"
  | "seat"
  | "finish"
  | "noShow"
  | "rebook"
  | "cancel"
  | "create"
  | "walkIn"
  | "waitlistAdd"
  | "waitlistSeat"
  | "waitlistRemove"
  | "cancelMany"
  | "seatMany"
  | "finishMany"
  | "noShowMany"
  | "rebookMany"
  | "moveMany"
  | "deleteMany"
  | "replace"
  | "hoursSave"
  | "hoursRemove"
  | "tableSave"
  | "tablesAdd"
  | "tableRemove"
  | "bookingRules"
  | "onlineBooking"
  | "publicProfile"
  | "memberRole"
  | "memberRemove"
  | "layoutUse"
  | "layoutNew"
  | "layoutSave"
  | "layoutRemove"
  | "layoutEnd"
  | "layoutDrop"
  | "layoutUndo"
  | "appChange"
  | "appRemove"
  | "unknown";

const MANY: Record<string, ChangeKind> = {
  cancel: "cancelMany",
  seated: "seatMany",
  attended: "finishMany",
  no_show: "noShowMany",
  booked: "rebookMany",
  move: "moveMany",
  delete: "deleteMany",
};

/** The changes to the restaurant itself, shown against what is set now. */
const SETUP: Partial<Record<string, ChangeKind>> = {
  saveOpeningHours: "hoursSave",
  removeOpeningHours: "hoursRemove",
  saveTable: "tableSave",
  addTables: "tablesAdd",
  removeTable: "tableRemove",
  updateBookingRules: "bookingRules",
  updateOnlineBooking: "onlineBooking",
  updatePublicProfile: "publicProfile",
  changeMemberRole: "memberRole",
  removeMember: "memberRemove",
};

/** The changes of the floor layouts, shown as the server says they would leave the room. */
const LAYOUTS = ["switchLayout", "saveLayout", "removeLayout", "takeBackLayout"];
export const isLayout = (call: ToolCall): boolean => LAYOUTS.includes(call.name);

/** The changes that alter which tables parties can have: after one, an open seating plan looks for tables again. */
const SEATING = ["addTables", "saveTable", "removeTable", "updateBookingRules", ...LAYOUTS];
export const changesSeating = (call: ToolCall): boolean => SEATING.includes(call.name);

/** Going back, by what is taken back. */
const TAKE_BACK: Record<string, ChangeKind> = {
  end_current: "layoutEnd",
  drop_planned: "layoutDrop",
  undo_last_change: "layoutUndo",
};

export const isSetup = (call: ToolCall): boolean => SETUP[call.name] !== undefined;

/** The changes with no way back once the server has them. Their approval is held for a few seconds first. */
const FINAL: ChangeKind[] = ["cancel", "cancelMany", "deleteMany", "waitlistRemove", "memberRemove"];
export const isFinal = (kind: ChangeKind): boolean => FINAL.includes(kind);

/** The changes that take something away, shown in red. */
export const isRemoval = (kind: ChangeKind): boolean =>
  isFinal(kind) || kind === "hoursRemove" || kind === "tableRemove" || kind === "layoutRemove" || kind === "appRemove";

/** The reservations a bulk change is about, once each. */
export const reservationIdsOf = (call: ToolCall): string[] => [...new Set(names(call.input.reservationIds) ?? [])];

const MODIFY_FIELDS = ["date", "time", "partySize", "tables", "guestName", "note"];

/** A reservation edit that only sets the tables is a move; any other is a modify. */
function modifyKind(call: ToolCall): ChangeKind {
  const sent = MODIFY_FIELDS.filter((field) => call.input[field] !== undefined);
  return sent.length === 1 && sent[0] === "tables" ? "move" : "modify";
}

/** What a status change is for: any other status than these is a booking being brought back. */
const STATUS_KIND: Record<string, ChangeKind> = { seated: "seat", attended: "finish", no_show: "noShow" };

export function changeKind(call: ToolCall): ChangeKind {
  switch (call.name) {
    case "modifyReservation":
      return modifyKind(call);
    case "setReservationStatus":
      return STATUS_KIND[String(call.input.status)] ?? "rebook";
    case "cancelReservation":
      return "cancel";
    case "createReservation":
      return "create";
    case "addWalkIn":
      return "walkIn";
    case "addToWaitlist":
      return "waitlistAdd";
    case "seatFromWaitlist":
      return "waitlistSeat";
    case "removeFromWaitlist":
      return "waitlistRemove";
    case "changeManyReservations":
      return MANY[String(call.input.action)] ?? "unknown";
    case "changeReservations":
      return "replace";
    case "switchLayout":
      return "layoutUse";
    case "saveLayout":
      return call.input.layout === undefined ? "layoutNew" : "layoutSave";
    case "removeLayout":
      return "layoutRemove";
    case "takeBackLayout":
      return TAKE_BACK[String(call.input.what)] ?? "unknown";
    case "changeApp":
      return appRequests(call.input).every((request) => request.method === "DELETE") ? "appRemove" : "appChange";
    default:
      return SETUP[call.name] ?? "unknown";
  }
}

const KIND_TITLE: Record<ChangeKind, MessageKey> = {
  modify: "assistant.change.modify",
  move: "assistant.change.move",
  seat: "assistant.change.seat",
  finish: "assistant.change.finish",
  noShow: "assistant.change.noShow",
  rebook: "assistant.change.rebook",
  cancel: "assistant.change.cancel",
  create: "assistant.change.create",
  walkIn: "assistant.change.walkIn",
  waitlistAdd: "assistant.change.waitlistAdd",
  waitlistSeat: "assistant.change.waitlistSeat",
  waitlistRemove: "assistant.change.waitlistRemove",
  cancelMany: "assistant.change.cancelMany",
  seatMany: "assistant.change.seatMany",
  finishMany: "assistant.change.finishMany",
  noShowMany: "assistant.change.noShowMany",
  rebookMany: "assistant.change.rebookMany",
  moveMany: "assistant.change.moveMany",
  deleteMany: "assistant.change.deleteMany",
  replace: "assistant.change.replace",
  hoursSave: "assistant.change.hoursSave",
  hoursRemove: "assistant.change.hoursRemove",
  tableSave: "assistant.change.tableSave",
  tablesAdd: "assistant.change.tablesAdd",
  tableRemove: "assistant.change.tableRemove",
  bookingRules: "assistant.change.bookingRules",
  onlineBooking: "assistant.change.onlineBooking",
  publicProfile: "assistant.change.publicProfile",
  memberRole: "assistant.change.memberRole",
  memberRemove: "assistant.change.memberRemove",
  layoutUse: "assistant.change.layoutUse",
  layoutNew: "layouts.edit.newTitle",
  layoutSave: "assistant.change.layoutSave",
  layoutRemove: "assistant.change.layoutRemove",
  layoutEnd: "assistant.change.layoutEnd",
  layoutDrop: "assistant.change.layoutDrop",
  layoutUndo: "assistant.change.layoutUndo",
  appChange: "assistant.change.appChange",
  appRemove: "assistant.change.appRemove",
  unknown: "assistant.change.unknown",
};

/** The tables a call adds in one go, as they were sent. */
export const tablesAsked = (call: ToolCall): Record<string, unknown>[] => (Array.isArray(call.input.tables) ? call.input.tables.map(record) : []);

/** The tables a batch add made, as the server answered. Those that were there already are not among them. */
export const addedTables = (call: ToolCall): Record<string, unknown>[] => (Array.isArray(call.output?.added) ? call.output.added.map(record) : []);

/** The parties a change of reservations is about, as they were sent. */
export const partiesAsked = (call: ToolCall): Record<string, unknown>[] => (Array.isArray(call.input.changes) ? call.input.changes.map(record) : []);

/** How many things a change is about, for its title. */
function countOf(call: ToolCall): number {
  if (call.name === "addTables") return tablesAsked(call).length;
  if (call.name === "changeReservations") return partiesAsked(call).length;
  return reservationIdsOf(call).length;
}

export function changeTitle(call: ToolCall): string {
  const count = countOf(call);
  return t(KIND_TITLE[changeKind(call)], { count });
}

/** One reservation of a bulk change that was applied, and the status or the day it had. */
function changedOnes(call: ToolCall): { id: string; previousStatus: string; previousDate: string }[] {
  const changed = call.output?.changed;
  if (!Array.isArray(changed)) return [];
  return changed.map(record).map((row) => ({ id: String(row.id ?? ""), previousStatus: String(row.previousStatus ?? ""), previousDate: String(row.previousDate ?? "") }));
}

/** Whether every reservation of a bulk change can go back to what it was. */
function manyReverts(call: ToolCall): boolean {
  const action = text(call.input.action) ?? "";
  if (action === "cancel" || action === "delete" || changedCount(call) === 0) return false;
  if (action === "move") return changedOnes(call).every((row) => row.previousDate !== "");
  return changedOnes(call).every((row) => statusReverts(row.previousStatus, action));
}
export const changedCount = (call: ToolCall): number => changedOnes(call).length;
/** The reservations of a bulk change that Undo has already put back, when some of them could not be. */
export const undoneIds = (call: ToolCall): string[] => names(call.output?.undoneIds) ?? [];

/** The reservations of a bulk change the server left as they were. */
export function refusedOnes(call: ToolCall): { name?: string; code: string }[] {
  const refused = call.output?.refused;
  return Array.isArray(refused) ? refused.map(record).map((row) => ({ name: text(row.guestName), code: String(row.code ?? "") })) : [];
}

export type ModifyField = "date" | "time" | "party" | "tables" | "name" | "note";

export interface ModifyRow {
  field: ModifyField;
  before: string | number | string[];
  after: string | number | string[];
}

/** What the call sets in one field, when that differs from the reservation. */
type RowOf = (call: ToolCall, reservation: Reservation, tables: Table[]) => ModifyRow | undefined;

const dateRow: RowOf = (call, reservation) => {
  const date = text(call.input.date);
  return date && date !== reservation.date ? { field: "date", before: reservation.date, after: date } : undefined;
};

const timeRow: RowOf = (call, reservation) => {
  const time = text(call.input.time);
  return time && time !== reservation.time ? { field: "time", before: reservation.time, after: time } : undefined;
};

const partyRow: RowOf = (call, reservation) => {
  const party = count(call.input.partySize);
  return party !== undefined && party !== reservation.partySize ? { field: "party", before: reservation.partySize, after: party } : undefined;
};

const tablesRow: RowOf = (call, reservation, tables) => {
  const wanted = names(call.input.tables);
  if (!wanted) return undefined;
  const current = reservation.tables ?? [];
  const next = wanted.map((value) => tableId(value, tables));
  return sameSet(current, next) ? undefined : { field: "tables", before: tableNames(current, tables), after: tableNames(next, tables) };
};

const nameRow: RowOf = (call, reservation) => {
  const name = text(call.input.guestName);
  return name && name !== (reservation.guest.name ?? "") ? { field: "name", before: reservation.guest.name ?? "", after: name } : undefined;
};

// An empty note is a change too: it clears the one that is there.
const noteRow: RowOf = (call, reservation) => {
  const { note } = call.input;
  return typeof note === "string" && note !== (reservation.commentary ?? "") ? { field: "note", before: reservation.commentary ?? "", after: note } : undefined;
};

/** What a modify call would change, compared with the reservation as it is now. A field sent unchanged is left out. */
export function modifyRows(call: ToolCall, reservation: Reservation, tables: Table[]): ModifyRow[] {
  return [dateRow, timeRow, partyRow, tablesRow, nameRow, noteRow]
    .map((rowOf) => rowOf(call, reservation, tables))
    .filter((row): row is ModifyRow => row !== undefined);
}

/**
 * The engine's status moves (ALLOWED_TRANSITIONS in the API): for each status, the statuses it may be reached
 * from. A move from `previous` to `next` is undone by the move back, which exists when `previous` is reachable
 * from `next`.
 */
const REACHABLE_FROM: Record<string, string[]> = {
  booked: ["seated", "attended", "no_show"],
  seated: ["booked", "attended"],
  attended: ["seated"],
  no_show: ["booked"],
};

export function statusReverts(previous: string, next: string): boolean {
  return (REACHABLE_FROM[previous] ?? []).includes(next);
}

/** The reservation a successful change answered with, as the server showed it to the assistant. */
export function resultReservation(call: ToolCall): { id?: string; time?: string; guestName?: string; partySize?: number; tables: string[] } | null {
  const view = call.output?.reservation;
  if (typeof view !== "object" || view === null) return null;
  const raw = view as Record<string, unknown>;
  return {
    id: text(raw.id),
    time: text(raw.time),
    guestName: text(raw.guestName),
    partySize: count(raw.partySize),
    tables: Array.isArray(raw.tables) ? raw.tables.map((table) => text(record(table).name)).filter((name): name is string => Boolean(name)) : [],
  };
}

/**
 * The waitlist entry a change is about: the one a seat was given to (the person approved that id), or the one an
 * add created (the server names it in the result).
 */
export function waitlistEntryIdOf(call: ToolCall): string | undefined {
  if (call.name === "seatFromWaitlist") return text(call.input.entryId);
  if (call.name === "addToWaitlist") return text(record(call.output?.entry).id);
  return undefined;
}

/**
 * Whether an applied change can be taken back. `before` is the reservation as it was when the person approved.
 * A cancellation is the one change with no way back once it is applied, which is why the app holds its approval
 * for a few seconds first (`AssistantSession.held`).
 */
export function canUndo(call: ToolCall, before: Reservation | undefined): boolean {
  switch (call.name) {
    case "modifyReservation":
      return Boolean(before);
    case "setReservationStatus":
      return Boolean(before) && statusReverts(before?.status ?? "", text(call.input.status) ?? "");
    // A booking made by mistake is taken back by cancelling it.
    case "createReservation":
    case "addWalkIn":
      return Boolean(resultReservation(call)?.id);
    // A party added to the waitlist is removed again; a party seated from it goes back to its place (C80).
    case "addToWaitlist":
    case "seatFromWaitlist":
      return Boolean(waitlistEntryIdOf(call));
    case "changeManyReservations":
      return manyReverts(call);
    case "changeReservations":
      return wayBack(call) !== null;
    // A change made through the app's general tool has no general way back.
    case "removeMember":
    case "changeApp":
      return false;
    case "addTables":
      return addedTables(call).length > 0;
    default:
      return isSetup(call) && call.output?.before !== undefined;
  }
}

/** A booking made by mistake is taken back by cancelling it. */
async function undoCreated(venueId: string, call: ToolCall): Promise<void> {
  const id = resultReservation(call)?.id;
  if (!id) throw new Error("nothing to undo");
  await api.cancelReservation(venueId, id);
}

/** A party added to the waitlist is removed again; one seated from it goes back to its place. */
async function undoWaitlist(venueId: string, call: ToolCall): Promise<void> {
  const id = waitlistEntryIdOf(call);
  if (!id) throw new Error("nothing to undo");
  if (call.name === "addToWaitlist") await api.cancelWaitlist(venueId, id);
  else await api.unseatWaitlist(venueId, id);
}

/** A change of a reservation goes back to the reservation as it was. */
async function undoEdit(venueId: string, call: ToolCall, before: Reservation | undefined): Promise<void> {
  if (!before) throw new Error("nothing to undo");
  if (call.name === "setReservationStatus") {
    await api.setStatus(venueId, before.id, before.status);
    return;
  }
  // Date, time, party and tables go back together: the engine may have moved the tables for a new time or size.
  await api.modifyReservation(venueId, before.id, {
    date: before.date,
    time: before.time,
    partySize: before.partySize,
    ...(before.tables?.length ? { tables: before.tables } : {}),
    ...(text(call.input.guestName) && before.guest.name ? { guest: { name: before.guest.name } } : {}),
    ...(typeof call.input.note === "string" ? { commentary: before.commentary ?? "" } : {}),
  });
}

/** Take an applied change back through the staff API, as the person. Throws what the API answers. */
/**
 * What puts a change of reservations back: each party as it was, written only if nobody has changed it since. The
 * answer of an approval sent again has no way back, since that call changed nothing.
 */
export function wayBack(call: ToolCall): PlanApply | null {
  const date = text(call.output?.date);
  const back = Array.isArray(call.output?.back) ? call.output.back.map(record) : [];
  if (!date || back.length === 0 || back.some((row) => typeof row.expectedVersion !== "number")) return null;
  return { date, changes: back as unknown as PlanApply["changes"], create: [], cancel: [] };
}

async function undoPlaces(venueId: string, call: ToolCall): Promise<void> {
  const body = wayBack(call);
  if (!body) throw new Error("nothing to undo");
  // The same key for every try: an Undo whose answer was lost is not made twice.
  await api.applySeatingPlan(venueId, body, `undo-${call.id}`);
}

export async function undoChange(venueId: string, call: ToolCall, before: Reservation | undefined): Promise<void> {
  if (call.name === "changeReservations") return undoPlaces(venueId, call);
  if (call.name === "createReservation" || call.name === "addWalkIn") return undoCreated(venueId, call);
  if (call.name === "addToWaitlist" || call.name === "seatFromWaitlist") return undoWaitlist(venueId, call);
  if (isSetup(call)) return undoSetup(venueId, call);
  return undoEdit(venueId, call, before);
}

/**
 * Take a bulk change back, one reservation at a time, and answer the ids that are back. Those an earlier try put back
 * are left alone, so trying again finishes the rest.
 */
export async function undoMany(venueId: string, call: ToolCall): Promise<string[]> {
  const done = undoneIds(call);
  const moved = call.input.action === "move";
  const back = await Promise.all(
    changedOnes(call).map(async ({ id, previousStatus, previousDate }) => {
      if (done.includes(id)) return id;
      try {
        if (moved) await api.modifyReservation(venueId, id, { date: previousDate });
        else await api.setStatus(venueId, id, previousStatus);
        return id;
      } catch {
        // The answer may be what was lost, and not the change.
        const now = await api.getReservation(venueId, id).catch(() => null);
        return (moved ? now?.date === previousDate : now?.status === previousStatus) ? id : null;
      }
    }),
  );
  return back.filter((id) => id !== null);
}

/** Put the restaurant back as the server said it was `before`. What the change added is removed. */
async function undoSetup(venueId: string, call: ToolCall): Promise<void> {
  const before = call.output?.before ? record(call.output.before) : null;
  const now = record(call.output?.now);
  switch (call.name) {
    case "saveOpeningHours":
    case "removeOpeningHours":
      if (before) await api.upsertService(venueId, before as unknown as Service);
      else await api.deleteService(venueId, String(now.name));
      return;
    case "saveTable":
    case "removeTable": {
      if (!before) {
        await api.deleteTable(venueId, String(now.id));
        return;
      }
      const { id, name, seats, zone, shape, posX, posY, rotation } = before as unknown as Table;
      await api.upsertTable(venueId, { id, name, seats, zone, shape });
      if (call.name === "removeTable") await api.updateTableLayout(venueId, id, { x: posX, y: posY, rotation });
      return;
    }
    case "addTables":
      // Only the tables this change made go: the ones that were there already are not in its answer.
      for (const added of addedTables(call)) await api.deleteTable(venueId, String(added.id));
      return;
    case "updateBookingRules":
      await api.setConfig(venueId, before as Partial<VenueConfig>);
      return;
    case "updateOnlineBooking":
      await api.setOnlineBooking(venueId, before as OnlineBookingUpdate);
      return;
    case "updatePublicProfile":
      await api.setPublicProfile(venueId, before as ProfileUpdate);
      return;
    case "changeMemberRole":
      await api.changeMemberRole(venueId, String(before?.userId), before?.role as Role);
      return;
    default:
      throw new Error("nothing to undo");
  }
}

type KnownReservation = (id: string) => Reservation | undefined;

/**
 * Send a held change through the staff API, for when the chat cannot carry its approval, and answer what the
 * assistant's own tool would have answered. The requests outlive the page. `known` is a reservation already read.
 */
export async function sendFinalChange(venueId: string, call: ToolCall, known: KnownReservation): Promise<Record<string, unknown>> {
  const keepalive = { keepalive: true };
  const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : "transient");
  try {
    switch (changeKind(call)) {
      case "cancel":
        await api.cancelReservation(venueId, reservationIdOf(call) ?? "", keepalive);
        return { ok: true };
      case "cancelMany": {
        // All at once: a page that is closing has no time to send one after the other.
        const ids = reservationIdsOf(call);
        const results = await Promise.allSettled(ids.map((id) => api.cancelReservation(venueId, id, keepalive)));
        const refused = results.flatMap((result, index) => {
          const id = ids[index] as string;
          return result.status === "rejected" ? [{ reservationId: id, guestName: known(id)?.guest.name, code: codeOf(result.reason) }] : [];
        });
        const changed = ids.filter((id) => !refused.some((row) => row.reservationId === id)).map((id) => ({ id }));
        return changed.length > 0 ? { ok: true, changed, refused } : { ok: false, code: refused[0]?.code, refused };
      }
      case "deleteMany": {
        const ids = reservationIdsOf(call);
        const results = await Promise.allSettled(ids.map((id) => api.deleteReservation(venueId, id, keepalive)));
        const refused = results.flatMap((result, index) => {
          const id = ids[index] as string;
          return result.status === "rejected" ? [{ reservationId: id, guestName: known(id)?.guest.name, code: codeOf(result.reason) }] : [];
        });
        const changed = ids.filter((id) => !refused.some((row) => row.reservationId === id)).map((id) => ({ id }));
        return changed.length > 0 ? { ok: true, changed, refused } : { ok: false, code: refused[0]?.code, refused };
      }
      case "waitlistRemove":
        await api.cancelWaitlist(venueId, text(call.input.entryId) ?? "", keepalive);
        return { ok: true };
      case "memberRemove":
        await api.removeMember(venueId, text(call.input.userId) ?? "", keepalive);
        return { ok: true };
      default:
        throw new Error("not a held change");
    }
  } catch (error) {
    return { ok: false, code: codeOf(error) };
  }
}

/** "Wed, Dec 16" or "mié, 16 dic", in the language of the app, with the year when it is not this one. */
export function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  const otherYear = iso.slice(0, 4) !== todayIso().slice(0, 4);
  return new Intl.DateTimeFormat(currentLocale(), { weekday: "short", day: "numeric", month: "short", ...(otherYear ? { year: "numeric" } : {}) }).format(
    new Date(year, month - 1, day),
  );
}
