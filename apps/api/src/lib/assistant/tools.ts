import { tool } from "ai";
import { z } from "zod";
import { addDays } from "../time";
import { PLAN_TOOLS, planTools } from "./plan-tools";
import { list, nameMatches, reservationView, tableView, waitlistView, type TableView } from "./views";

/** One answer of the venue's own HTTP API: its JSON body, or the error code it refused with. */
export type VenueAnswer = { ok: true; data: unknown } | { ok: false; code: string };

/**
 * The venue's HTTP API as the signed-in caller sees it. Every path is relative to `/v1/venues/{venueId}`, and the
 * venue id is fixed by the route that builds this, so no tool input can name another venue (ADR-0027).
 */
export interface VenueApi {
  get(path: string, query?: Record<string, string | number | undefined>): Promise<VenueAnswer>;
  /** A write. `toolCallId` becomes the `Idempotency-Key`, so approving the same call twice applies it once. */
  post(path: string, toolCallId: string, body?: unknown): Promise<VenueAnswer>;
}

export interface ToolsContext {
  api: VenueApi;
  /** Today's date in the venue's time zone. */
  today: string;
}

const MAX_ROWS = 120;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Calendar date, YYYY-MM-DD, in the venue's time zone");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("Time of day, 24-hour HH:MM");
const partySize = z.number().int().min(1).max(500).describe("Number of guests");
// An id goes into a request path, so it is one path segment of plain characters and nothing else.
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const reservationId = id.describe("Reservation id, taken from a tool result");
const tables = z
  .array(z.string().min(1).max(100))
  .max(20)
  .describe("Table ids (or exact table names) from listTables, getFloorStatus or findFreeTables");
const guestName = z.string().trim().min(1).max(200).describe("Guest name");
const note = z.string().trim().max(500).describe("Note for the staff (allergies, occasion, seating wishes)");
const STATUSES = ["booked", "seated", "attended", "no_show", "cancelled"] as const;

const fail = (code: string) => ({ ok: false as const, code });
const segment = (value: string) => encodeURIComponent(value);

/**
 * The assistant's tools. A read tool runs when the model calls it. A write tool runs only after the person approved
 * that exact call (`WRITE_TOOL_APPROVAL`). Both act through `VenueApi`, so the HTTP routes keep deciding what the
 * caller may do, what is valid, and what gets recorded.
 */
export function assistantTools({ api, today }: ToolsContext) {
  let catalog: Promise<TableView[]> | undefined;
  const tableCatalog = () =>
    (catalog ??= api.get("/tables").then((answer) => (answer.ok ? list(record(answer.data).tables).map(tableView) : [])));

  /** Table ids for what the model sent: an id stays, an exact table name becomes its id, anything else is left for the API to refuse. */
  async function tableIds(values: string[] | undefined): Promise<string[] | undefined> {
    if (!values) return undefined;
    const known = await tableCatalog();
    return values.map((value) => {
      if (known.some((table) => table.id === value)) return value;
      const wanted = value.trim().toLowerCase();
      return known.find((table) => table.name.trim().toLowerCase() === wanted)?.id ?? value;
    });
  }

  async function reservationAnswer(answer: VenueAnswer) {
    if (!answer.ok) return fail(answer.code);
    return { ok: true as const, reservation: reservationView(answer.data, await tableCatalog()) };
  }

  async function reservationsAnswer(answer: VenueAnswer, keep: (row: ReturnType<typeof reservationView>) => boolean) {
    if (!answer.ok) return fail(answer.code);
    const known = await tableCatalog();
    const rows = list(record(answer.data).reservations)
      .map((row) => reservationView(row, known))
      .filter(keep);
    return { ok: true as const, count: rows.length, truncated: rows.length > MAX_ROWS, reservations: rows.slice(0, MAX_ROWS) };
  }

  return {
    ...planTools,
    listReservations: tool({
      description:
        "List the reservations of one date (default today), earliest first. Use it for questions about the day, upcoming arrivals, or to find a booking by its time or table. Cancelled ones are left out unless asked for.",
      inputSchema: z.object({
        date: date.optional(),
        fromTime: time.optional().describe("Only reservations at or after this time"),
        toTime: time.optional().describe("Only reservations at or before this time"),
        statuses: z.array(z.enum(STATUSES)).optional().describe("Only these statuses. Default: every status except cancelled"),
      }),
      execute: async (input) => {
        const day = input.date ?? today;
        const answer = await api.get("/agenda", { date: day });
        const wanted: readonly string[] = input.statuses ?? STATUSES.filter((status) => status !== "cancelled");
        const result = await reservationsAnswer(
          answer,
          (row) =>
            wanted.includes(row.status) &&
            (input.fromTime === undefined || row.time >= input.fromTime) &&
            (input.toTime === undefined || row.time <= input.toTime),
        );
        return result.ok ? { ...result, date: day } : result;
      },
    }),

    findReservations: tool({
      description:
        "Find reservations by guest name, tolerant of typos and partial names, over a range of dates (default: yesterday to tomorrow). Returns every match with its date, time, party size, status and tables.",
      inputSchema: z.object({
        name: z.string().trim().min(1).max(200).describe("Guest name or part of it"),
        dateFrom: date.optional().describe("First date of the range. Default: yesterday"),
        dateTo: date.optional().describe("Last date of the range, inclusive. Default: tomorrow"),
      }),
      execute: async (input) => {
        const from = input.dateFrom ?? addDays(today, -1);
        // ISO dates compare as text. A range given backwards is read as its first day.
        let to = input.dateTo ?? addDays(today, 1);
        if (to < from) to = from;
        // The search route takes an exclusive end date.
        const answer = await api.get("/reservations/search", { dateStart: from, dateEnd: addDays(to, 1) });
        const result = await reservationsAnswer(answer, (row) => nameMatches(input.name, row.guestName));
        return result.ok ? { ...result, dateFrom: from, dateTo: to } : result;
      },
    }),

    getReservation: tool({
      description: "Read one reservation by id: date, time, party size, status, guest name, tables and note.",
      inputSchema: z.object({ reservationId }),
      execute: async (input) => reservationAnswer(await api.get(`/reservations/${segment(input.reservationId)}`)),
    }),

    getFloorStatus: tool({
      description:
        "The floor at a moment (default now): each table with its seats and zone, and the party holding it, if any. Use it to see which tables are free or who sits where.",
      inputSchema: z.object({ date: date.optional(), time: time.optional() }),
      execute: async (input) => {
        const answer = await api.get("/floor", { date: input.date, time: input.time });
        if (!answer.ok) return fail(answer.code);
        return {
          ok: true as const,
          tables: list(record(answer.data).tables).map((raw) => {
            const table = record(raw);
            return {
              ...tableView(table),
              occupied: table.occupied === true,
              reservationId: typeof table.reservationId === "string" ? table.reservationId : undefined,
              guestName: typeof table.guestName === "string" && table.guestName !== "" ? table.guestName : undefined,
              partySize: typeof table.partySize === "number" ? table.partySize : undefined,
            };
          }),
        };
      },
    }),

    findFreeTables: tool({
      description:
        "Which tables are free for a party at a date and time, for the length of a booking of that size, and which are held and until when. Use it before moving a party or booking a specific table.",
      inputSchema: z.object({ date, time, partySize }),
      execute: async (input) => {
        const answer = await api.get("/tables/availability", input);
        if (!answer.ok) return fail(answer.code);
        const known = new Map((await tableCatalog()).map((table) => [table.id, table]));
        const rows = list(record(answer.data).tables).map((raw) => {
          const row = record(raw);
          const tableId = String(row.id ?? "");
          return {
            ...(known.get(tableId) ?? { id: tableId, name: tableId, seats: 0 }),
            available: row.available === true,
            heldBy: typeof row.reservedBy === "string" ? row.reservedBy : undefined,
            heldUntil: typeof row.reservedUntil === "string" ? row.reservedUntil : undefined,
          };
        });
        return { ok: true as const, free: rows.filter((row) => row.available), held: rows.filter((row) => !row.available) };
      },
    }),

    getAvailableTimes: tool({
      description: "The times of a date a party of that size can still book, by service. Use it to suggest another time when one is full.",
      inputSchema: z.object({ date, partySize }),
      execute: async (input) => {
        const answer = await api.get("/availability", input);
        if (!answer.ok) return fail(answer.code);
        const services = Object.entries(record(record(answer.data).availability)).map(([service, slots]) => ({
          service,
          availableTimes: list(slots)
            .map(record)
            .filter((slot) => slot.available === true)
            .map((slot) => String(slot.time)),
        }));
        return { ok: true as const, date: input.date, partySize: input.partySize, services };
      },
    }),

    listTables: tool({
      description: "Every table of the venue: id, name, seats and zone.",
      inputSchema: z.object({}),
      execute: async () => ({ ok: true as const, tables: await tableCatalog() }),
    }),

    listServices: tool({
      description: "The venue's services (lunch, dinner): opening hours and the weekdays each opens on (1 Monday to 7 Sunday).",
      inputSchema: z.object({}),
      execute: async () => {
        const answer = await api.get("/services");
        if (!answer.ok) return fail(answer.code);
        return {
          ok: true as const,
          services: list(record(answer.data).services).map((raw) => {
            const service = record(raw);
            return {
              name: String(service.name ?? ""),
              opens: String(service.openStart ?? ""),
              closes: String(service.openEnd ?? ""),
              weekdays: list(service.days),
              minPartySize: typeof service.minPartySize === "number" ? service.minPartySize : undefined,
              maxPartySize: typeof service.maxPartySize === "number" ? service.maxPartySize : undefined,
            };
          }),
        };
      },
    }),

    listWaitlist: tool({
      description: "The parties waiting for a table, longest wait first (default: today's queue).",
      inputSchema: z.object({ date: date.optional() }),
      execute: async (input) => {
        const answer = await api.get("/waitlist", { date: input.date });
        if (!answer.ok) return fail(answer.code);
        return { ok: true as const, entries: list(record(answer.data).entries).map(waitlistView) };
      },
    }),

    createReservation: tool({
      description:
        "Book a table. Without `tables` the engine picks tables that fit. The person approves it in the app before it is applied.",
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
    }),

    modifyReservation: tool({
      description:
        "Change a reservation: its date, time, party size, tables, guest name or note. Send only the fields that change. `tables` replaces the whole list of tables, so to move a party send the complete new list. The person approves it in the app before it is applied.",
      inputSchema: z
        .object({
          reservationId,
          date: date.optional(),
          time: time.optional(),
          partySize: partySize.optional(),
          tables: tables.min(1).optional(),
          guestName: guestName.optional(),
          note: note.optional(),
        })
        .refine((input) => Object.keys(input).some((key) => key !== "reservationId" && input[key as keyof typeof input] !== undefined), {
          message: "Send at least one field to change",
        }),
      execute: async (input, { toolCallId }) =>
        reservationAnswer(
          await api.post(`/reservations/${segment(input.reservationId)}/modify`, toolCallId, {
            date: input.date,
            time: input.time,
            partySize: input.partySize,
            tables: await tableIds(input.tables),
            guest: input.guestName ? { name: input.guestName } : undefined,
            commentary: input.note,
          }),
        ),
    }),

    setReservationStatus: tool({
      description:
        'Change a reservation\'s status. "seated": the party sat down (it needs a table). "attended": the visit is over and the table is free. "no_show": the party never came. "booked": put a seated, finished or no-show reservation back to booked. Allowed moves: booked to seated or no_show; seated to attended or back to booked; attended back to seated or booked; no_show back to booked. The person approves it in the app before it is applied.',
      inputSchema: z.object({ reservationId, status: z.enum(["booked", "seated", "attended", "no_show"]) }),
      execute: async (input, { toolCallId }) =>
        reservationAnswer(
          await api.post(`/reservations/${segment(input.reservationId)}/status`, toolCallId, { status: input.status }),
        ),
    }),

    cancelReservation: tool({
      description:
        "Cancel a reservation and free its tables. Once applied it is final. The person approves it in the app, which gives them a few seconds to take the approval back before it is applied.",
      inputSchema: z.object({ reservationId }),
      execute: async (input, { toolCallId }) =>
        reservationAnswer(await api.post(`/reservations/${segment(input.reservationId)}/cancel`, toolCallId)),
    }),

    addWalkIn: tool({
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
    }),

    addToWaitlist: tool({
      description:
        "Add a party to today's waitlist when no table is free. The person approves it in the app before it is applied.",
      inputSchema: z.object({ partySize, guestName: guestName.optional() }),
      execute: async (input, { toolCallId }) => {
        // The API answers with the whole queue. The ids that already waited tell which entry is the new one, and
        // the app needs that id to take the party off again when the person presses Undo.
        const before = await api.get("/waitlist");
        const known = new Set(before.ok ? list(record(before.data).entries).map((row) => String(record(row).id ?? "")) : []);
        const answer = await api.post("/waitlist", toolCallId, {
          partySize: input.partySize,
          guest: input.guestName ? { name: input.guestName } : undefined,
        });
        if (!answer.ok) return fail(answer.code);
        const entries = list(record(answer.data).entries).map(waitlistView);
        const alike = (row: (typeof entries)[number]) => row.partySize === input.partySize && (row.guestName ?? "") === (input.guestName ?? "");
        const unseen = entries.filter((row) => !known.has(row.id));
        // A repeat of the same call adds nothing, so nothing is new: then it is the newest party that looks like it.
        const [entry] = (unseen.some(alike) ? unseen.filter(alike) : entries.filter(alike)).sort((a, b) =>
          b.waitingSince.localeCompare(a.waitingSince),
        );
        return { ok: true as const, waiting: entries.length, entry, entries };
      },
    }),

    seatFromWaitlist: tool({
      description:
        "Seat a waiting party now: the engine picks a table and the entry leaves the waitlist. The person approves it in the app before it is applied, and can undo it there: the party then waits again in the place it had.",
      inputSchema: z.object({ entryId: id.describe("Waitlist entry id, taken from listWaitlist") }),
      execute: async (input, { toolCallId }) =>
        reservationAnswer(await api.post(`/waitlist/${segment(input.entryId)}/seat`, toolCallId)),
    }),
  };
}

export type AssistantTools = ReturnType<typeof assistantTools>;

/** The tools that only read. Each runs as soon as the model calls it. */
export const READ_TOOLS = [
  "listReservations",
  "findReservations",
  "getReservation",
  "getFloorStatus",
  "findFreeTables",
  "getAvailableTimes",
  "listTables",
  "listServices",
  "listWaitlist",
] as const satisfies readonly (keyof AssistantTools)[];

/** The tools that change something. Each of their calls waits for the person's approval, whatever its input. */
export const WRITE_TOOLS = [
  "createReservation",
  "modifyReservation",
  "setReservationStatus",
  "cancelReservation",
  "addWalkIn",
  "addToWaitlist",
  "seatFromWaitlist",
] as const satisfies readonly (keyof AssistantTools)[];

/**
 * The approval policy of every chat: a call runs without the person only when its tool is a known read, or works on the
 * seating plan, which is a draft that only the person can apply. A tool added later and left out of these lists therefore waits for approval, which is the safe way to be forgotten.
 */
export function assistantToolApproval({ toolCall }: { toolCall: { toolName: string } }): "not-applicable" | "user-approval" {
  return ([...READ_TOOLS, ...PLAN_TOOLS] as string[]).includes(toolCall.toolName) ? "not-applicable" : "user-approval";
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
