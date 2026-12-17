import { z } from "zod";
import { BLOCKED_DATES_MAX, MAX_ACTIVE_PER_GUEST_MAX, MAX_ADVANCE_DAYS_MAX } from "../booking-policy";
import { turnTimesSchema } from "../turn-times";

export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
// Closing at midnight is 24:00.
export const clock = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/);
export const weekdays = z.array(z.number().int().min(1).max(7)).min(1).max(7).describe("Days it opens on, 1 Monday to 7 Sunday");
export const hoursName = z.string().trim().min(1).max(100);
export const minutes = z.number().int().min(0);
export const tableRef = z.string().min(1).max(100).describe("Table id or exact table name, from listTables");
export const userId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .describe("Member id, from listTeam");
export const role = z
  .enum(["read", "write", "admin"])
  .describe('read: sees everything, changes nothing. write: also takes and changes reservations. admin: also the setup and the team. The app names them "View only", "Can edit" and "Admin" ("Solo ver", "Puede editar", "Admin" in Spanish)');
export const changesSomething = (input: object) => Object.values(input).some((value) => value !== undefined);
export const AT_LEAST_ONE = { message: "Send at least one setting to change" };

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
