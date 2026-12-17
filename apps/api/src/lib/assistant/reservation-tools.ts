import { tool } from "ai";
import { z } from "zod";
import { fail, segment } from "./tool-support";
import type { ToolEnv } from "./tool-env";
import { date, guestName, MAX_ROWS, note, partySize, reservationId, tables, time } from "./tool-inputs";
import type { VenueApi } from "./venue-api";
import { reservationView, type ReservationView, type TableView } from "./views";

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

type BulkAction = "cancel" | "booked" | "seated" | "attended" | "no_show";
type ChangedRow = ReservationView & { previousStatus?: string };
type RefusedRow = { reservationId: string; guestName?: string; date?: string; time?: string; code: string };

/** One reservation of a bulk change: what it became, or why it was refused. */
async function changeOne(
  { api, known, action, id, toolCallId }: { api: VenueApi; known: TableView[]; action: BulkAction; id: string; toolCallId: string },
): Promise<{ changed: ChangedRow } | { refused: RefusedRow }> {
  const path = `/reservations/${segment(id)}`;
  const before = await api.get(path);
  if (!before.ok) return { refused: { reservationId: id, code: before.code } };
  const was = reservationView(before.data, known);
  const key = `${toolCallId}/${id}`;
  const answer = action === "cancel" ? await api.post(`${path}/cancel`, key) : await api.post(`${path}/status`, key, { status: action });
  if (!answer.ok) return { refused: { reservationId: id, guestName: was.guestName, date: was.date, time: was.time, code: answer.code } };
  const now = reservationView(answer.data, known);
  // An approval sent again finds the new status already there. What it was before is then not known.
  return { changed: { ...now, previousStatus: was.status === now.status ? undefined : was.status } };
}

async function changeMany({ api, tableCatalog }: ToolEnv, action: BulkAction, reservationIds: string[], toolCallId: string) {
  const known = await tableCatalog();
  const changed: ChangedRow[] = [];
  const refused: RefusedRow[] = [];
  // One after the other: each takes the locks of its own tables and guest.
  for (const id of new Set(reservationIds)) {
    const result = await changeOne({ api, known, action, id, toolCallId });
    if ("changed" in result) changed.push(result.changed);
    else refused.push(result.refused);
  }
  const [first] = refused;
  return changed.length === 0 && first ? { ...fail(first.code), refused } : { ok: true as const, changed, refused };
}

export function changeManyReservationsTool(env: ToolEnv) {
  return tool({
    description:
      "Do the same thing to several reservations at once, as one change the person approves once: cancel them all, or give them all a status. Use it whenever a request to cancel or to change the status covers more than one reservation; a change of time, size, visit, area or tables is changeReservations. The app lists every one of them on the card. Answers with the ones that changed and the ones that could not.",
    inputSchema: z.object({
      action: z.enum(["cancel", "booked", "seated", "attended", "no_show"]).describe("`cancel`, or the status to give them, with the meaning of setReservationStatus"),
      reservationIds: z.array(reservationId).min(1).max(MAX_ROWS),
    }),
    execute: ({ action, reservationIds }, { toolCallId }) => changeMany(env, action, reservationIds, toolCallId),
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
