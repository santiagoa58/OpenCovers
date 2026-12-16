import { tool } from "ai";
import { z } from "zod";
import { addDays } from "../time";
import { LAYOUT_WRITE_TOOLS, layoutTools, type LayoutProposals } from "./layout-tools";
import { APP_TOOLS, openScreen, planTools } from "./plan-tools";
import { setupTools } from "./setup-tools";
import { layoutMark, list, nameMatches, record, reservationView, tableView, waitlistView, type ReservationView, type TableView } from "./views";

/** One answer of the venue's own HTTP API: its JSON body, or the error code it refused with. */
export type VenueAnswer = { ok: true; data: unknown } | { ok: false; code: string; details?: unknown };

/**
 * The venue's HTTP API as the signed-in caller sees it. Every path is relative to `/v1/venues/{venueId}`, and the
 * venue id is fixed by the route that builds this, so no tool input can name another venue (ADR-0027).
 */
export interface VenueApi {
  get(path: string, query?: Record<string, string | number | undefined>): Promise<VenueAnswer>;
  /** A write. `toolCallId` becomes the `Idempotency-Key`, so approving the same call twice applies it once. */
  post(path: string, toolCallId: string, body?: unknown): Promise<VenueAnswer>;
  put(path: string, toolCallId: string, body: unknown): Promise<VenueAnswer>;
  patch(path: string, toolCallId: string, body: unknown): Promise<VenueAnswer>;
  delete(path: string, toolCallId: string, body?: unknown): Promise<VenueAnswer>;
}

export interface ToolsContext {
  api: VenueApi;
  /** Today's date in the venue's time zone. */
  today: string;
  layouts: LayoutProposals;
}

/** The most reservations one answer lists, and so the most one call can change: the model names them by id. */
const MAX_ROWS = 200;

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
/** A search with no last day ends here: after every date a reservation can have. */
const NO_LAST_DAY = "9999-12-30";

const fail = (code: string) => ({ ok: false as const, code });
const segment = (value: string) => encodeURIComponent(value);

/**
 * The assistant's tools. A read tool runs when the model calls it. A write tool runs only after the person approved
 * that exact call (`WRITE_TOOL_APPROVAL`). Both act through `VenueApi`, so the HTTP routes keep deciding what the
 * caller may do, what is valid, and what gets recorded.
 */
export function assistantTools({ api, today, layouts }: ToolsContext) {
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

  /** The names of the opening hours the restaurant has now. A reservation keeps the name of hours that were removed. */
  async function hoursNow(): Promise<Set<string> | { code: string }> {
    const answer = await api.get("/services");
    return answer.ok
      ? new Set(list(record(answer.data).services).map((service) => String(record(service).name ?? "")))
      : { code: answer.code };
  }

  return {
    ...planTools,
    openScreen,
    findReservations: tool({
      description:
        "Find reservations over any range of days, with any mix of filters. With no input it answers every reservation from today on. Says how many match and for how many guests, in all and per day, and lists them earliest first. Each one names the opening hours it was made in; `hoursRemoved` marks those whose hours the restaurant no longer has.",
      inputSchema: z.object({
        dateFrom: date.optional().describe("First day. Default: today, or yesterday when looking for a name"),
        dateTo: date.optional().describe("Last day, inclusive. Default: no last day"),
        name: z.string().trim().min(1).max(200).optional().describe("Guest name or part of it. Typos are tolerated"),
        hours: z.string().trim().min(1).max(200).optional().describe("Name of the opening hours, or part of it, also of hours that were removed"),
        onlyRemovedHours: z.boolean().optional().describe("Only reservations whose opening hours no longer exist"),
        statuses: z.array(z.enum(STATUSES)).min(1).optional().describe("Default: every status except cancelled"),
        fromTime: time.optional().describe("Only reservations at or after this time of day"),
        toTime: time.optional().describe("Only reservations at or before this time of day"),
        minPartySize: partySize.optional(),
        maxPartySize: partySize.optional(),
        tables: tables.optional().describe("Only reservations at any of these tables, by id or name"),
        withoutTable: z.boolean().optional().describe("Only reservations that have no table"),
      }),
      execute: async (input) => {
        const from = input.dateFrom ?? (input.name ? addDays(today, -1) : today);
        // ISO dates compare as text. A range given backwards is read as its first day.
        const to = input.dateTo === undefined ? undefined : input.dateTo < from ? from : input.dateTo;
        // The search route takes an exclusive end date.
        const [answer, known, hours, at] = await Promise.all([
          api.get("/reservations/search", { dateStart: from, dateEnd: addDays(to ?? NO_LAST_DAY, 1) }),
          tableCatalog(),
          hoursNow(),
          tableIds(input.tables),
        ]);
        if (!answer.ok) return fail(answer.code);
        // Without them nothing could be marked, and "none were left behind" would be a guess.
        if ("code" in hours) return fail(hours.code);
        const statuses: readonly string[] = input.statuses ?? STATUSES.filter((status) => status !== "cancelled");
        const rows = list(record(answer.data).reservations)
          .map((raw) => {
            const row = reservationView(raw, known);
            return row.service && !hours.has(row.service) ? { ...row, hoursRemoved: true } : row;
          })
          .filter(
            (row) =>
              statuses.includes(row.status) &&
              (!input.name || nameMatches(input.name, row.guestName)) &&
              (!input.hours || nameMatches(input.hours, row.service)) &&
              (!input.onlyRemovedHours || "hoursRemoved" in row) &&
              (!input.fromTime || row.time >= input.fromTime) &&
              (!input.toTime || row.time <= input.toTime) &&
              (!input.minPartySize || row.partySize >= input.minPartySize) &&
              (!input.maxPartySize || row.partySize <= input.maxPartySize) &&
              (!at || row.tables.some((table) => at.includes(table.id))) &&
              (!input.withoutTable || row.tables.length === 0),
          );
        // Every day's totals, so nobody has to add them up, and a list that was cut still says what it leaves out.
        const perDay: Record<string, { count: number; guests: number }> = {};
        for (const row of rows) {
          const { count, guests } = perDay[row.date] ?? { count: 0, guests: 0 };
          perDay[row.date] = { count: count + 1, guests: guests + row.partySize };
        }
        return {
          ok: true as const,
          dateFrom: from,
          dateTo: to,
          count: rows.length,
          guests: rows.reduce((sum, row) => sum + row.partySize, 0),
          perDay,
          reservations: rows.slice(0, MAX_ROWS),
          ...(rows.length > MAX_ROWS ? { truncated: true } : {}),
        };
      },
    }),

    getReservation: tool({
      description: "Read one reservation by id: date, time, party size, status, guest name, tables and note.",
      inputSchema: z.object({ reservationId }),
      execute: async (input) => reservationAnswer(await api.get(`/reservations/${segment(input.reservationId)}`)),
    }),

    getFloorStatus: tool({
      description:
        "The floor at a moment (default now): each table with its seats and zone, and the party holding it, if any. Use it to see which tables are free or who sits where. A table that is `closed` then takes no party, and tables joined then are used together.",
      inputSchema: z.object({ date: date.optional(), time: time.optional() }),
      execute: async (input) => {
        const answer = await api.get("/floor", { date: input.date, time: input.time });
        if (!answer.ok) return fail(answer.code);
        const known = await tableCatalog();
        return {
          ok: true as const,
          tables: list(record(answer.data).tables).map((raw) => {
            const table = record(raw);
            return {
              ...tableView(table),
              ...layoutMark(table, known),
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
        "Which tables are free for a party at a date and time, for the length of a booking of that size, which are held and until when, and which the floor layout then does not offer. Joined tables are free together: book all of them. Use it before moving a party or booking a specific table.",
      inputSchema: z.object({ date, time, partySize }),
      execute: async (input) => {
        const answer = await api.get("/tables/availability", input);
        if (!answer.ok) return fail(answer.code);
        const catalogNow = await tableCatalog();
        const known = new Map(catalogNow.map((table) => [table.id, table]));
        const rows = list(record(answer.data).tables).map((raw) => {
          const row = record(raw);
          const tableId = String(row.id ?? "");
          return {
            ...(known.get(tableId) ?? { id: tableId, name: tableId, seats: 0 }),
            available: row.available === true,
            heldBy: typeof row.reservedBy === "string" ? row.reservedBy : undefined,
            heldUntil: typeof row.reservedUntil === "string" ? row.reservedUntil : undefined,
            ...layoutMark(row, catalogNow),
            offered: row.unavailable === undefined,
          };
        });
        const those = (wanted: (row: (typeof rows)[number]) => boolean) => rows.filter(wanted).map(({ offered: _offered, available: _available, ...row }) => row);
        return {
          ok: true as const,
          free: those((row) => row.available),
          held: those((row) => row.offered && !row.available),
          notOffered: those((row) => !row.offered),
        };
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

    explainTime: tool({
      description: "Why a party can or cannot be booked at a date and time: every reason that rules it out, and the nearest times that work.",
      inputSchema: z.object({ date, time, partySize }),
      execute: async (input) => {
        const answer = await api.get("/availability/explain", input);
        if (!answer.ok) return fail(answer.code);
        const { available, reasons, nearest } = record(answer.data);
        return { ok: true as const, available: available === true, reasons: list(reasons), nearestTimes: list(nearest) };
      },
    }),

    listTables: tool({
      description:
        "Every table of the venue: id, name, seats, zone and place on the floor plan. `extra` marks a table that is in the room only while a floor layout puts it out. It does not say which are closed at a time: getLayouts, getFloorStatus and findFreeTables do.",
      inputSchema: z.object({}),
      execute: async () => {
        const answer = await api.get("/tables");
        if (!answer.ok) return fail(answer.code);
        return {
          ok: true as const,
          tables: list(record(answer.data).tables).map((raw) => ({ ...tableView(raw), x: Number(record(raw).posX), y: Number(record(raw).posY) })),
        };
      },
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

    changeManyReservations: tool({
      description:
        "Do the same thing to several reservations at once, as one change the person approves once: cancel them all, or give them all a status. Use it whenever a request covers more than one reservation. The app lists every one of them on the card. Answers with the ones that changed and the ones that could not.",
      inputSchema: z.object({
        action: z.enum(["cancel", "booked", "seated", "attended", "no_show"]).describe("`cancel`, or the status to give them, with the meaning of setReservationStatus"),
        reservationIds: z.array(reservationId).min(1).max(MAX_ROWS),
      }),
      execute: async ({ action, reservationIds }, { toolCallId }) => {
        const known = await tableCatalog();
        const changed: (ReservationView & { previousStatus?: string })[] = [];
        const refused: { reservationId: string; guestName?: string; date?: string; time?: string; code: string }[] = [];
        // One after the other: each takes the locks of its own tables and guest.
        for (const id of new Set(reservationIds)) {
          const path = `/reservations/${segment(id)}`;
          const before = await api.get(path);
          if (!before.ok) {
            refused.push({ reservationId: id, code: before.code });
            continue;
          }
          const was = reservationView(before.data, known);
          const key = `${toolCallId}/${id}`;
          const answer = action === "cancel" ? await api.post(`${path}/cancel`, key) : await api.post(`${path}/status`, key, { status: action });
          if (answer.ok) {
            const now = reservationView(answer.data, known);
            // An approval sent again finds the new status already there. What it was before is then not known.
            changed.push({ ...now, previousStatus: was.status === now.status ? undefined : was.status });
          }
          else refused.push({ reservationId: id, guestName: was.guestName, date: was.date, time: was.time, code: answer.code });
        }
        const [first] = refused;
        return changed.length === 0 && first ? { ...fail(first.code), refused } : { ok: true as const, changed, refused };
      },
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

    removeFromWaitlist: tool({
      description: "Take a waiting party off the waitlist. The person approves it in the app before it is applied.",
      inputSchema: z.object({
        entryId: id.describe("Waitlist entry id, taken from listWaitlist"),
        date: date.optional().describe("The day whose waitlist the party is on. Default: today"),
      }),
      execute: async (input, { toolCallId }) => {
        const waiting = await api.get("/waitlist", { date: input.date });
        const entry = waiting.ok ? list(record(waiting.data).entries).find((row) => record(row).id === input.entryId) : undefined;
        const answer = await api.post(`/waitlist/${segment(input.entryId)}/cancel`, toolCallId);
        return answer.ok ? { ok: true as const, entry: entry && waitlistView(entry) } : fail(answer.code);
      },
    }),

    ...setupTools({ api, today }),
    ...layoutTools(layouts),
  };
}

export type AssistantTools = ReturnType<typeof assistantTools>;

/** The tools that only read. Each runs as soon as the model calls it. */
export const READ_TOOLS = [
  "findReservations",
  "getReservation",
  "getFloorStatus",
  "findFreeTables",
  "getAvailableTimes",
  "explainTime",
  "listTables",
  "listServices",
  "listWaitlist",
  "getSettings",
  "listTeam",
  "getLayouts",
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
  "removeFromWaitlist",
  "changeManyReservations",
  "saveOpeningHours",
  "removeOpeningHours",
  "saveTable",
  "removeTable",
  "updateBookingRules",
  "updateOnlineBooking",
  "updatePublicProfile",
  "changeMemberRole",
  "removeMember",
  ...LAYOUT_WRITE_TOOLS,
] as const satisfies readonly (keyof AssistantTools)[];

/**
 * The tools only an admin is offered, because their routes take nobody else. The route still decides: this keeps the
 * assistant from proposing to the rest of the team what would be refused.
 */
export const ADMIN_TOOLS = [
  "listTeam",
  "saveOpeningHours",
  "removeOpeningHours",
  "saveTable",
  "removeTable",
  "updateBookingRules",
  "updateOnlineBooking",
  "updatePublicProfile",
  "changeMemberRole",
  "removeMember",
] as const satisfies readonly (keyof AssistantTools)[];

export function offeredTools(tools: AssistantTools, role: string): (keyof AssistantTools)[] {
  const names = Object.keys(tools) as (keyof AssistantTools)[];
  if (role === "admin") return names;
  const withheld: readonly string[] = role === "write" ? ADMIN_TOOLS : [...ADMIN_TOOLS, ...WRITE_TOOLS];
  return names.filter((name) => !withheld.includes(name));
}

/**
 * The approval policy of every chat: a call runs without the person only when its tool is a known read, or one the app
 * runs itself: the seating plan, which is a draft that only the person can save, and opening a screen. A tool added later and left out of these lists therefore waits for approval, which is the safe way to be forgotten.
 */
export function assistantToolApproval({ toolCall }: { toolCall: { toolName: string } }): "not-applicable" | "user-approval" {
  return ([...READ_TOOLS, ...APP_TOOLS] as string[]).includes(toolCall.toolName) ? "not-applicable" : "user-approval";
}
