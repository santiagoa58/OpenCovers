import { isDeepStrictEqual } from "node:util";
import { tool } from "ai";
import { z } from "zod";
import { BLOCKED_DATES_MAX, MAX_ACTIVE_PER_GUEST_MAX, MAX_ADVANCE_DAYS_MAX } from "../booking-policy";
import { turnTimesSchema } from "../turn-times";
import type { VenueApi } from "./tools";
import { list, record } from "./views";

/**
 * The tools that set the restaurant up: opening hours, tables, booking rules, online booking, the public profile and
 * the team (ADR-0027). Each write answers with what was there `before`, so the staff app can offer Undo: null for
 * something new, and nothing at all when the call found things as it wanted them. That is also what an approval sent
 * again finds after its first answer was lost, and by then nobody knows what was there before.
 *
 * Kept out on purpose, because it would pass through the model's provider: API keys, invitation links and the email
 * account (secrets), and the email addresses of the team. The app shows those on their own screens.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Closing at midnight is 24:00.
const clock = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/);
const weekdays = z.array(z.number().int().min(1).max(7)).min(1).max(7).describe("Days it opens on, 1 Monday to 7 Sunday");
const hoursName = z.string().trim().min(1).max(100);
const minutes = z.number().int().min(0);
const tableRef = z.string().min(1).max(100).describe("Table id or exact table name, from listTables");
const userId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .describe("Member id, from listTeam");
const role = z
  .enum(["read", "write", "admin"])
  .describe("read: sees everything, changes nothing. write: also takes and changes reservations. admin: also the setup and the team");
const changesSomething = (input: object) => Object.values(input).some((value) => value !== undefined);
const AT_LEAST_ONE = { message: "Send at least one setting to change" };

/** The settings the assistant reads and changes, with the names and the units the API gives them. */
export const bookingRulesSchema = z.object({
  blockedDates: z
    .array(z.object({ from: day, to: day }))
    .max(BLOCKED_DATES_MAX)
    .optional()
    .describe("Closed dates: ranges of days on which nothing can be booked. Replaces the whole list, so send the current ones too"),
  slotIntervalMinutes: minutes.optional().describe("A time is offered every so many minutes"),
  leadTimeMinutes: minutes.optional().describe("Minimum notice before a booking"),
  lastSeatingOffsetMinutes: minutes.optional().describe("The last booking is this long before closing"),
  turnTimes: turnTimesSchema
    .optional()
    .describe(
      "How long a party keeps its table, by party size: rows in ascending `upTo`, the last one for every larger party too. Replaces all rows",
    ),
  overbookingCeiling: minutes.max(1000).optional().describe("The most guests taken at one time without a table. 0 is off"),
  maxAdvanceDays: minutes.max(MAX_ADVANCE_DAYS_MAX).nullable().optional().describe("How many days ahead can be booked. null is no limit"),
  maxActivePerGuestPerDay: z
    .number()
    .int()
    .min(1)
    .max(MAX_ACTIVE_PER_GUEST_MAX)
    .nullable()
    .optional()
    .describe("Reservations one guest may have in a day. null is no limit"),
  notificationsEnabled: z.boolean().optional().describe("Email guests when a reservation is made, changed or cancelled"),
  enabled: z.boolean().optional().describe("Let outside apps with an API key add reservations. The team and the booking page are not affected"),
});

export const onlineBookingSchema = z.object({
  enabled: z.boolean().optional().describe("Take reservations online"),
  services: z.array(hoursName).min(1).nullable().optional().describe("Names of the opening hours guests can book. null is all"),
  weekdays: weekdays.nullable().optional().describe("Days guests can book, 1 Monday to 7 Sunday. null is all"),
  minPartySize: z.number().int().min(1).max(100).optional(),
  maxPartySize: z.number().int().min(1).max(100).optional(),
  leadTimeMinutes: minutes.max(10080).optional().describe("Minimum notice for online bookings"),
  maxAdvanceDays: minutes.max(1000).nullable().optional().describe("How many days ahead guests can book. null follows the booking rules"),
  selfServiceCutoffMinutes: minutes.max(10080).optional().describe("Guests can change or cancel until this long before"),
  maxOpenBookingsPerContact: z
    .number()
    .int()
    .min(1)
    .max(20)
    .nullable()
    .optional()
    .describe("Reservations one guest can hold at once. null is no limit"),
  publicZones: z.array(z.string().min(1).max(100)).max(10).optional().describe("Areas guests may choose from: none, or at least two"),
  showServiceNames: z.boolean().optional().describe("Show the names of the opening hours to guests"),
  privacyNoticeUrl: z.string().max(2048).nullable().optional().describe("Link to the restaurant's privacy notice, https"),
  allowedOrigins: z
    .array(z.string().max(2048))
    .max(10)
    .optional()
    .describe("Websites that may show the booking page, such as a bare https origin. Replaces the whole list"),
});

const line = (max: number) => z.string().trim().max(max).nullable().optional();
export const publicProfileSchema = z.object({
  publicProfileEnabled: z.boolean().optional().describe("Publish the profile for search engines"),
  street: line(200),
  locality: line(100).describe("City or town"),
  postalCode: line(20),
  region: line(100),
  country: line(2).describe("Two-letter country code"),
  phone: line(30).describe("The restaurant's own public phone"),
  websiteUrl: line(2048).describe("https link"),
  bookingUrl: line(2048).describe("https link"),
  cuisine: line(100),
  priceRange: z.enum(["$", "$$", "$$$", "$$$$"]).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

const pick = (value: unknown, names: readonly string[]): Record<string, unknown> => {
  const from = record(value);
  return Object.fromEntries(names.filter((name) => from[name] !== undefined).map((name) => [name, from[name]]));
};
const fieldsOf = (schema: z.ZodObject) => Object.keys(schema.shape);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const segment = (value: string) => encodeURIComponent(value);
const fail = (code: string) => ({ ok: false as const, code });

/** The API leaves out a party size without a limit. It is said here, or Undo would keep the limit that was added. */
const hoursView = (value: unknown) => ({
  minPartySize: null,
  maxPartySize: null,
  ...pick(value, ["name", "openStart", "openEnd", "days", "minPartySize", "maxPartySize"]),
});
const tableFields = ["id", "name", "seats", "zone", "shape", "posX", "posY", "rotation"];

/** What a write changed. `before` is left out when it changed nothing. */
function changeOf(before: Record<string, unknown> | null, now: Record<string, unknown>) {
  return { ok: true as const, ...(isDeepStrictEqual(before, now) ? {} : { before }), now };
}
/** What was to be removed is not there: it is what the person wanted, and there is nothing to put back. */
const alreadyRemoved = { ok: true as const, alreadyRemoved: true as const };

/** The first free place of the plan, row by row, so that new tables do not land on one another (as the app's own form does). */
export function freePlace(taken: { posX?: unknown; posY?: unknown }[]): { x: number; y: number } {
  for (let cell = 0; ; cell++) {
    const x = 60 + (cell % 5) * 120;
    const y = 60 + Math.floor(cell / 5) * 120;
    if (!taken.some((table) => Math.abs(Number(table.posX) - x) < 80 && Math.abs(Number(table.posY) - y) < 80)) return { x, y };
  }
}

/** A code for a new table, made from its name and not used by another. */
export function tableCode(name: string, taken: string[]): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "table";
  let code = base;
  for (let n = 2; taken.includes(code); n++) code = `${base}-${n}`;
  return code;
}

/** A member without the address. Someone may have signed up with their address as their name. */
const memberView = (row: Record<string, unknown>) => ({
  userId: String(row.userId ?? ""),
  name: String(row.name ?? "").split("@")[0],
  role: String(row.role ?? ""),
});

export function setupTools({ api, today }: { api: VenueApi; today: string }) {
  async function rowsOf(path: string, key: string): Promise<Record<string, unknown>[] | { code: string }> {
    const answer = await api.get(path);
    return answer.ok ? list(record(answer.data)[key]).map(record) : { code: answer.code };
  }

  /** Change some of the settings of one route, and answer what those settings were. */
  async function update(path: string, toolCallId: string, input: Record<string, unknown>) {
    const current = await api.get(path);
    if (!current.ok) return fail(current.code);
    const names = Object.keys(input).filter((name) => input[name] !== undefined);
    const answer = await api.put(path, toolCallId, input);
    if (!answer.ok) return fail(answer.code);
    // Booking lengths are left out of the settings when the restaurant has none of its own.
    const settings = (data: unknown) => ({
      ...pick(data, names),
      ...(names.includes("turnTimes") ? { turnTimes: list(record(data).turnTimes) } : {}),
    });
    return changeOf(settings(current.data), settings(answer.data));
  }

  return {
    getSettings: tool({
      description:
        "The restaurant's settings: closed dates and booking rules, online booking, and the public profile. Use it to answer questions about them, and before changing a setting that replaces a whole list.",
      inputSchema: z.object({}),
      execute: async () => {
        const [config, online, profile] = await Promise.all([api.get("/config"), api.get("/online-booking"), api.get("/public-profile")]);
        for (const answer of [config, online, profile]) if (!answer.ok) return fail(answer.code);
        return {
          ok: true as const,
          bookingRules: config.ok ? pick(config.data, fieldsOf(bookingRulesSchema)) : {},
          onlineBooking: online.ok ? pick(online.data, fieldsOf(onlineBookingSchema)) : {},
          publicProfile: profile.ok ? pick(profile.data, fieldsOf(publicProfileSchema)) : {},
        };
      },
    }),

    saveOpeningHours: tool({
      description:
        "Add opening hours or change existing ones, found by their name. Send only what changes; new hours need both times, and open every day unless weekdays are given. A name cannot be changed: that is new hours and removing the old ones. Reservations already made stay as they are. The person approves it in the app before it is applied.",
      inputSchema: z.object({
        name: hoursName,
        openStart: clock.optional().describe("Opening time, 24-hour HH:MM"),
        openEnd: clock.optional().describe("Closing time, 24-hour HH:MM. Earlier than the opening time when it closes after midnight"),
        days: weekdays.optional(),
        minPartySize: z.number().int().min(1).nullable().optional().describe("Smallest party. null is no limit"),
        maxPartySize: z.number().int().min(1).nullable().optional().describe("Largest party. null is no limit"),
      }),
      execute: async (input, { toolCallId }) => {
        const all = await rowsOf("/services", "services");
        if ("code" in all) return fail(all.code);
        const current = all.find((row) => same(String(row.name), input.name));
        const openStart = input.openStart ?? current?.openStart;
        const openEnd = input.openEnd ?? current?.openEnd;
        if (!openStart || !openEnd) return fail("opening_hours_need_both_times");
        const answer = await api.post("/services", toolCallId, {
          ...input,
          name: current?.name ?? input.name,
          openStart,
          openEnd,
        });
        if (!answer.ok) return fail(answer.code);
        const saved = list(record(answer.data).services).find((row) => record(row).name === (current?.name ?? input.name));
        return changeOf(current ? hoursView(current) : null, hoursView(saved));
      },
    }),

    removeOpeningHours: tool({
      description:
        "Remove opening hours, by name. Nothing new can be booked in them; reservations already made stay, and the answer says how many are still to come. The person approves it in the app before it is applied.",
      inputSchema: z.object({ name: hoursName }),
      execute: async ({ name }, { toolCallId }) => {
        const all = await rowsOf("/services", "services");
        if ("code" in all) return fail(all.code);
        const current = all.find((row) => same(String(row.name), name));
        if (!current) return alreadyRemoved;
        const answer = await api.delete(`/services/${segment(String(current.name))}`, toolCallId);
        if (!answer.ok) return fail(answer.code);
        const later = await api.get("/reservations/search", {
          dateStart: today,
          dateEnd: "9999-12-31",
          status: "booked",
        });
        const left = later.ok ? list(record(later.data).reservations).filter((row) => record(row).service === current.name).length : undefined;
        return {
          ok: true as const,
          before: hoursView(current),
          reservationsStillBooked: left,
        };
      },
    }),

    saveTable: tool({
      description:
        "Add a table to the normal floor plan for good, or change one by naming it in `table`. For a table that is there only for a time, use switchLayout or saveLayout. A new table needs a name and its seats, and gets a free place on the floor plan. Send only what changes. The person approves it in the app before it is applied.",
      inputSchema: z
        .object({
          table: tableRef.optional().describe("The table to change, by id or exact name. Leave it out to add one"),
          name: z.string().trim().min(1).max(100).optional(),
          seats: z.number().int().min(1).max(500).optional(),
          zone: z.string().trim().max(100).optional().describe("Area of the restaurant. Empty for none"),
          shape: z.enum(["round", "oval", "square", "rectangle", "long"]).optional(),
        })
        .refine((input) => input.table !== undefined || (input.name !== undefined && input.seats !== undefined), {
          message: "A new table needs a name and its seats",
        }),
      execute: async ({ table, ...input }, { toolCallId }) => {
        const all = await rowsOf("/tables", "tables");
        if ("code" in all) return fail(all.code);
        const find = (value: string) => all.find((row) => row.id === value) ?? all.find((row) => same(String(row.name), value));
        const current = table === undefined ? undefined : find(table);
        if (table !== undefined && !current) return fail("table_not_found");
        if (current?.layoutOnly) return fail("extra_table_of_a_layout");
        if (!current) {
          const twin = all.find((row) => same(String(row.name), input.name ?? ""));
          // A table just like the one asked for may be the one this approval added the first time it was sent, or one
          // that was always there. Either way there is nothing left to add, and Undo must not take it away.
          if (twin) {
            const alike = Object.entries(input).every(([name, value]) => value === undefined || twin[name] === value);
            return alike ? { ok: true as const, now: pick(twin, tableFields) } : fail("table_name_taken");
          }
        }
        const id = current
          ? String(current.id)
          : tableCode(
              input.name ?? "",
              all.map((row) => String(row.id)),
            );
        const next = {
          id,
          ...pick(current, ["name", "seats", "zone", "shape"]),
          ...pick(input, ["name", "seats", "zone", "shape"]),
        };
        const answer = await api.post("/tables", toolCallId, next);
        if (!answer.ok) return fail(answer.code);
        if (!current)
          await api.patch(`/tables/${segment(id)}`, toolCallId, {
            ...freePlace(all),
            rotation: 0,
          });
        const saved = list(record(answer.data).tables).find((row) => record(row).id === id);
        return changeOf(current ? pick(current, tableFields) : null, pick(saved, tableFields));
      },
    }),

    removeTable: tool({
      description:
        "Remove a table from the restaurant for good. A table that only cannot be used for a time stays: close it with switchLayout. It is refused while reservations still hold it, and the answer then says how many and the first date: move those first. The person approves it in the app before it is applied.",
      inputSchema: z.object({ table: tableRef }),
      execute: async ({ table }, { toolCallId }) => {
        const all = await rowsOf("/tables", "tables");
        if ("code" in all) return fail(all.code);
        const current = all.find((row) => row.id === table) ?? all.find((row) => same(String(row.name), table));
        if (!current) return alreadyRemoved;
        if (current.layoutOnly) return fail("extra_table_of_a_layout");
        const answer = await api.delete(`/tables/${segment(String(current.id))}`, toolCallId);
        if (!answer.ok)
          return {
            ...fail(answer.code),
            ...pick(answer.details, ["reservations", "nextDate"]),
          };
        return { ok: true as const, before: pick(current, tableFields) };
      },
    }),

    updateBookingRules: tool({
      description:
        "Change closed dates or booking rules. Send only the settings that change. They apply to new reservations. The person approves it in the app before it is applied.",
      inputSchema: bookingRulesSchema.refine(changesSomething, AT_LEAST_ONE),
      execute: async (input, { toolCallId }) => update("/config", toolCallId, input),
    }),

    updateOnlineBooking: tool({
      description:
        "Change what guests can do on the online booking page, or turn it on or off. Send only the settings that change. The person approves it in the app before it is applied.",
      inputSchema: onlineBookingSchema.refine(changesSomething, AT_LEAST_ONE),
      execute: async (input, { toolCallId }) => update("/online-booking", toolCallId, input),
    }),

    updatePublicProfile: tool({
      description:
        "Change the restaurant's public profile for search engines: address, public phone, links, cuisine and price range. Send only what changes; null clears a detail. The person approves it in the app before it is applied.",
      inputSchema: publicProfileSchema.refine(changesSomething, AT_LEAST_ONE),
      execute: async (input, { toolCallId }) => update("/public-profile", toolCallId, input),
    }),

    listTeam: tool({
      description: "The members of the team: name and role.",
      inputSchema: z.object({}),
      execute: async () => {
        const members = await rowsOf("/members", "members");
        return "code" in members ? fail(members.code) : { ok: true as const, members: members.map(memberView) };
      },
    }),

    changeMemberRole: tool({
      description: "Change what a member of the team can do. The person approves it in the app before it is applied.",
      inputSchema: z.object({ userId, role }),
      execute: async (input, { toolCallId }) => {
        const members = await rowsOf("/members", "members");
        if ("code" in members) return fail(members.code);
        const member = members.find((row) => row.userId === input.userId);
        if (!member) return fail("member_not_found");
        const before = memberView(member);
        const answer = await api.patch(`/members/${segment(input.userId)}`, toolCallId, { role: input.role });
        return answer.ok ? changeOf(before, { ...before, role: input.role }) : fail(answer.code);
      },
    }),

    removeMember: tool({
      description:
        "Take away a member's access to this restaurant. It cannot be undone: they would need a new invitation. The person approves it in the app, which gives them a few seconds to take the approval back.",
      inputSchema: z.object({ userId }),
      execute: async (input, { toolCallId }) => {
        const members = await rowsOf("/members", "members");
        if ("code" in members) return fail(members.code);
        const member = members.find((row) => row.userId === input.userId);
        if (!member) return alreadyRemoved;
        const answer = await api.delete(`/members/${segment(input.userId)}`, toolCallId);
        return answer.ok ? { ok: true as const, before: memberView(member) } : fail(answer.code);
      },
    }),
  };
}
