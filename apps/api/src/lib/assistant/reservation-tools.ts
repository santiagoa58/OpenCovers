import { tool } from "ai";
import { z } from "zod";
import { fail, segment } from "./tool-support";
import type { ToolEnv } from "./tool-env";
import { date, guestName, MAX_ROWS, note, partySize, reservationId, tables, time } from "./tool-inputs";
import type { VenueApi } from "./venue-api";
import { record, reservationView, type ReservationView, type TableView } from "./views";

export function createReservationTool({ api, tableIds, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      "Book one new party; two or more new parties together go to reportGuestList. Without `tables` the engine gives one table that fits the party and never joins tables. When none is free it refuses with `no_suitable_table`, and `joinable` then names tables that could be joined (with their `zone`); nothing is booked. The person approves it in the app before it is applied.",
    inputSchema: z.object({
      date,
      time,
      partySize,
      guestName: guestName.optional(),
      tables: tables.optional(),
      note: note.optional(),
    }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(
        await api.post("/reservations", toolCallId, {
          date: input.date,
          time: input.time,
          partySize: input.partySize,
          tables: await tableIds(input.tables),
          guest: input.guestName ? { name: input.guestName } : undefined,
          commentary: input.note,
        }),
      ),
  });
}

export function modifyReservationTool({ api, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      "Change one reservation's guest name or note, or move it to another day. Send only the fields that change. A move to another day keeps its time and its tables when they are free then. For the time, party size, visit length, area or tables of a reservation of the same day, use changeReservations. The person approves it in the app before it is applied.",
    inputSchema: z
      .object({ reservationId, date: date.optional(), guestName: guestName.optional(), note: note.optional() })
      .refine((input) => input.date !== undefined || input.guestName !== undefined || input.note !== undefined, {
        message: "Send at least one field to change",
      }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(
        await api.post(`/reservations/${segment(input.reservationId)}/modify`, toolCallId, {
          date: input.date,
          guest: input.guestName ? { name: input.guestName } : undefined,
          commentary: input.note,
        }),
      ),
  });
}

export function setReservationStatusTool({ api, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      'Change a reservation\'s status. "seated": the party sat down (it needs a table). "attended": the visit is over and the table is free. "no_show": the party never came. "booked": put a seated, finished or no-show reservation back to booked. Allowed moves: booked to seated or no_show; seated to attended or back to booked; attended back to seated or booked; no_show back to booked. The person approves it in the app before it is applied.',
    inputSchema: z.object({ reservationId, status: z.enum(["booked", "seated", "attended", "no_show"]) }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(
        await api.post(`/reservations/${segment(input.reservationId)}/status`, toolCallId, { status: input.status }),
      ),
  });
}

export function cancelReservationTool({ api, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      "Cancel a reservation and free its tables. Once applied it is final. The person approves it in the app, which gives them a few seconds to take the approval back before it is applied.",
    inputSchema: z.object({ reservationId }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(await api.post(`/reservations/${segment(input.reservationId)}/cancel`, toolCallId)),
  });
}

type BulkAction = "cancel" | "move" | "booked" | "seated" | "attended" | "no_show" | "delete";
type ChangedRow = ReservationView & { previousStatus?: string; previousDate?: string };
/** A reservation that is gone: what it was, when it was read before the delete. */
type DeletedRow = { id: string; status: "deleted"; guestName?: string; date?: string; time?: string; previousStatus?: string };

/** The request that does one action to one reservation. */
function send(api: VenueApi, path: string, key: string, action: Exclude<BulkAction, "delete">, date: string | undefined) {
  if (action === "cancel") return api.post(`${path}/cancel`, key);
  if (action === "move") return api.post(`${path}/modify`, key, { date });
  return api.post(`${path}/status`, key, { status: action });
}
type RefusedRow = { reservationId: string; guestName?: string; date?: string; time?: string; code: string };

/** The smallest table that is free at that time and seats the party by itself, if there is one. */
async function freeTable(api: VenueApi, known: TableView[], at: { date: string; time: string; partySize: number }): Promise<string | undefined> {
  const answer = await api.get("/tables/availability", at);
  if (!answer.ok) return undefined;
  const rows = record(answer.data).tables;
  const free = new Set((Array.isArray(rows) ? rows.map(record) : []).filter((row) => row.available === true && !row.unavailable && !row.joined).map((row) => String(row.id)));
  return known.filter((table) => free.has(table.id) && table.seats >= at.partySize).sort((one, other) => one.seats - other.seats)[0]?.id;
}

type OneChange = { api: VenueApi; known: TableView[]; action: BulkAction; date?: string; id: string; toolCallId: string };

/**
 * One delete of a bulk change. An approval sent again finds the reservation gone: the same key then answers the first
 * delete, so it is still a reservation this change deleted.
 */
async function deleteOne({ api, known, id, toolCallId }: OneChange): Promise<{ changed: DeletedRow } | { refused: RefusedRow }> {
  const path = `/reservations/${segment(id)}`;
  const before = await api.get(path);
  if (!before.ok && before.code !== "reservation_not_found") return { refused: { reservationId: id, code: before.code } };
  const was = before.ok ? reservationView(before.data, known) : undefined;
  const answer = await api.delete(path, `${toolCallId}/${id}`);
  if (!answer.ok) return { refused: { reservationId: id, guestName: was?.guestName, date: was?.date, time: was?.time, code: answer.code } };
  return { changed: { id, status: "deleted", guestName: was?.guestName, date: was?.date, time: was?.time, previousStatus: was?.status } };
}

/** One reservation of a bulk change: what it became, or why it was refused. */
async function changeOne(change: OneChange): Promise<{ changed: ChangedRow | DeletedRow } | { refused: RefusedRow }> {
  if (change.action === "delete") return deleteOne(change);
  const { api, known, action, date, id, toolCallId } = change;
  const path = `/reservations/${segment(id)}`;
  const before = await api.get(path);
  if (!before.ok) return { refused: { reservationId: id, code: before.code } };
  const was = reservationView(before.data, known);
  const key = `${toolCallId}/${id}`;
  let answer = await send(api, path, key, action, date);
  // Its own table is taken on the new day: it moves to the smallest free table that seats it.
  if (!answer.ok && answer.code === "slot_taken" && action === "move" && date) {
    const table = await freeTable(api, known, { date, time: was.time, partySize: was.partySize });
    if (table) answer = await api.post(`${path}/modify`, `${key}/table`, { date, tables: [table] });
  }
  if (!answer.ok) return { refused: { reservationId: id, guestName: was.guestName, date: was.date, time: was.time, code: answer.code } };
  const now = reservationView(answer.data, known);
  // An approval sent again finds the change already there. What it was before is then not known.
  if (action === "move") return { changed: { ...now, previousDate: was.date === now.date ? undefined : was.date } };
  return { changed: { ...now, previousStatus: was.status === now.status ? undefined : was.status } };
}

async function changeMany({ api, tableCatalog }: ToolEnv, { action, date, reservationIds }: { action: BulkAction; date?: string; reservationIds: string[] }, toolCallId: string) {
  const known = await tableCatalog();
  const changed: (ChangedRow | DeletedRow)[] = [];
  const refused: RefusedRow[] = [];
  // One after the other: each takes the locks of its own tables and guest.
  for (const id of new Set(reservationIds)) {
    const result = await changeOne({ api, known, action, date, id, toolCallId });
    if ("changed" in result) changed.push(result.changed);
    else refused.push(result.refused);
  }
  const [first] = refused;
  return changed.length === 0 && first ? { ...fail(first.code), refused } : { ok: true as const, changed, refused };
}

const BULK_ACTIONS = ["cancel", "move", "booked", "seated", "attended", "no_show"] as const;

/** `admin`: the person may also delete cancelled and no-show reservations, which only an admin may (ADR-0037). */
export function changeManyReservationsTool(env: ToolEnv, admin = false) {
  const actions: [BulkAction, ...BulkAction[]] = admin ? [...BULK_ACTIONS, "delete"] : [...BULK_ACTIONS];
  return tool({
    description: `Do the same thing to several reservations at once, as one change the person approves once: cancel them all, move them all to another day, or give them all a status${admin ? ", or delete cancelled and no-show ones for good" : ""}. Use it whenever a request to cancel, to move to another day or to change the status covers more than one reservation, however many; a change of time, size, visit, area or tables is changeReservations. A reservation moved to another day keeps its time, and its tables when they are free then; otherwise it gets the smallest free table that seats it.${admin ? " Only a cancelled or no-show reservation can be deleted, and a deleted one cannot be brought back." : ""} The app lists every one of them on the card. Answers with the ones that changed and the ones that could not.`,
    inputSchema: z
      .object({
        action: z.enum(actions).describe(`\`cancel\`, \`move\` to another day${admin ? ", `delete`" : ""}, or the status to give them, with the meaning of setReservationStatus`),
        date: date.optional().describe("With `move`: the day they move to"),
        reservationIds: z.array(reservationId).min(1).max(MAX_ROWS),
      })
      .refine((input) => (input.action === "move") === (input.date !== undefined), { message: "Send the date with move, and only with move" }),
    execute: (input, { toolCallId }) => changeMany(env, input, toolCallId),
  });
}

export function addWalkInTool({ api, tableIds, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      "Seat a party that arrived without a booking, now. Without `tables` the engine picks tables that fit. The person approves it in the app before it is applied.",
    inputSchema: z.object({ partySize, guestName: guestName.optional(), tables: tables.optional(), note: note.optional() }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(
        await api.post("/reservations/walk-in", toolCallId, {
          partySize: input.partySize,
          tables: await tableIds(input.tables),
          guest: input.guestName ? { name: input.guestName } : undefined,
          commentary: input.note,
        }),
      ),
  });
}
