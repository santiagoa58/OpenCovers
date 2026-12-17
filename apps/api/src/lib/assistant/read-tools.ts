import { tool } from "ai";
import { z } from "zod";
import { addDays } from "../time";
import { fail, segment } from "./tool-support";
import type { ToolEnv } from "./tool-env";
import { date, MAX_ROWS, NO_LAST_DAY, partySize, reservationId, STATUSES, tables, time } from "./tool-inputs";
import { layoutMark, list, nameMatches, record, reservationView, tableView, waitlistView, type ReservationView } from "./views";

const findReservationsInput = z.object({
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
  madeFrom: date.optional().describe("Only reservations made (booked into the app) on or after this day, whatever day they are for"),
  madeTo: date.optional().describe("Only reservations made on or before this day"),
});

type FindInput = z.infer<typeof findReservationsInput>;
type FoundRow = ReservationView & { hoursRemoved?: true };

/** The last day of the search, or none. ISO dates compare as text. A range given backwards is read as its first day. */
function lastDayOf(dateTo: string | undefined, from: string): string | undefined {
  if (dateTo === undefined) return undefined;
  return dateTo < from ? from : dateTo;
}

/** One test per filter the person gave, so a reservation is listed only when it passes all of them. */
function filtersOf(input: FindInput, statuses: readonly string[], at: string[] | undefined): ((row: FoundRow) => boolean)[] {
  return [
    (row) => statuses.includes(row.status),
    (row) => !input.name || nameMatches(input.name, row.guestName),
    (row) => !input.hours || nameMatches(input.hours, row.service),
    (row) => !input.onlyRemovedHours || "hoursRemoved" in row,
    (row) => !input.fromTime || row.time >= input.fromTime,
    (row) => !input.toTime || row.time <= input.toTime,
    (row) => !input.minPartySize || row.partySize >= input.minPartySize,
    (row) => !input.maxPartySize || row.partySize <= input.maxPartySize,
    (row) => !at || row.tables.some((table) => at.includes(table.id)),
    (row) => !input.withoutTable || row.tables.length === 0,
    // ISO dates compare as text.
    (row) => !input.madeFrom || (row.madeOn !== undefined && row.madeOn >= input.madeFrom),
    (row) => !input.madeTo || (row.madeOn !== undefined && row.madeOn <= input.madeTo),
  ];
}

/** Every day's totals, so nobody has to add them up, and a list that was cut still says what it leaves out. */
function perDayTotals(rows: FoundRow[]) {
  const perDay: Record<string, { count: number; guests: number }> = {};
  for (const row of rows) {
    const { count, guests } = perDay[row.date] ?? { count: 0, guests: 0 };
    perDay[row.date] = { count: count + 1, guests: guests + row.partySize };
  }
  return perDay;
}

async function findReservations({ api, today, timezone, tableCatalog, tableIds, hoursNow }: ToolEnv, input: FindInput) {
  const from = input.dateFrom ?? (input.name ? addDays(today, -1) : today);
  const to = lastDayOf(input.dateTo, from);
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
  const filters = filtersOf(input, statuses, at);
  const rows: FoundRow[] = list(record(answer.data).reservations)
    .map((raw): FoundRow => {
      const row = reservationView(raw, known, timezone);
      return row.service && !hours.has(row.service) ? { ...row, hoursRemoved: true } : row;
    })
    .filter((row) => filters.every((passes) => passes(row)));
  return {
    ok: true as const,
    dateFrom: from,
    dateTo: to,
    count: rows.length,
    guests: rows.reduce((sum, row) => sum + row.partySize, 0),
    perDay: perDayTotals(rows),
    reservations: rows.slice(0, MAX_ROWS),
    ...(rows.length > MAX_ROWS ? { truncated: true } : {}),
  };
}

export function findReservationsTool(env: ToolEnv) {
  return tool({
    description:
      `Find reservations over any range of days, with any mix of filters. With no input it answers every reservation from today on: use that when the person names no day. When it finds nothing, search wider (other days, statuses, a looser name) before saying so. Says how many match and for how many guests, in all and per day, and lists them earliest first. Each one says the day it was made (\`madeOn\`) and names the opening hours it was made in; \`hoursRemoved\` marks those whose hours the restaurant no longer has. A list holds at most ${MAX_ROWS}: \`truncated\` says it was cut while \`count\` stays the total, and the rest is reached by narrowing the search or by searching again once the first ones have changed.`,
    inputSchema: findReservationsInput,
    execute: (input) => findReservations(env, input),
  });
}

export function getReservationTool({ api, reservationAnswer }: ToolEnv) {
  return tool({
    description: "Read one reservation by id: date, time, party size, status, guest name, tables and note.",
    inputSchema: z.object({ reservationId }),
    execute: async (input) => reservationAnswer(await api.get(`/reservations/${segment(input.reservationId)}`)),
  });
}

export function getFloorStatusTool({ api, tableCatalog }: ToolEnv) {
  return tool({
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
  });
}

export function findFreeTablesTool({ api, tableCatalog }: ToolEnv) {
  return tool({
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
  });
}

export function getAvailableTimesTool({ api }: ToolEnv) {
  return tool({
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
  });
}

export function explainTimeTool({ api }: ToolEnv) {
  return tool({
    description: "Why a party can or cannot be booked at a date and time: every reason that rules it out, and the nearest times that work.",
    inputSchema: z.object({ date, time, partySize }),
    execute: async (input) => {
      const answer = await api.get("/availability/explain", input);
      if (!answer.ok) return fail(answer.code);
      const { available, reasons, nearest } = record(answer.data);
      return { ok: true as const, available: available === true, reasons: list(reasons), nearestTimes: list(nearest) };
    },
  });
}

export function listTablesTool({ api }: ToolEnv) {
  return tool({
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
  });
}

export function listServicesTool({ api }: ToolEnv) {
  return tool({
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
  });
}

export function listWaitlistTool({ api }: ToolEnv) {
  return tool({
    description: "The parties waiting for a table, longest wait first (default: today's queue).",
    inputSchema: z.object({ date: date.optional() }),
    execute: async (input) => {
      const answer = await api.get("/waitlist", { date: input.date });
      if (!answer.ok) return fail(answer.code);
      return { ok: true as const, entries: list(record(answer.data).entries).map(waitlistView) };
    },
  });
}
