import { and, eq } from "drizzle-orm";
import { reservations, services, venueOnlineBooking, venues } from "../db/schema";
import { isCommentary } from "./commentary";
import { normalizeContact, venueCountry } from "./contact";
import { effectivePublicZones, getOnlineBooking, LOCALES, type OnlineBooking, type Theme } from "./online-booking";
import { isSolution, parseChallenge, type FormChallenge } from "./public-challenge";
import { applyChannel } from "./reservation-channel";
import type { OnlineRules } from "./reservation-types";
import { linkExpiry } from "./self-service";
import { formatTime, isCalendarDate } from "./time";
import type { Db } from "./venue";

// The guest-facing channel of ADR-0017. Nothing here returns an id, a table, a zone or attribution.

const BOOKING_KEY = /^pk_[A-Za-z0-9_-]{22}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
// Unknown public fields are rejected; otherwise a misspelled field could silently change what a guest books.
const CREATE_FIELDS = new Set(["date", "time", "partySize", "guest", "commentary", "zone", "locale", "honeypot", "challenge", "solution"]);
const MODIFY_FIELDS = new Set(["version", "partySize", "commentary", "guest"]);

type VenueRow = typeof venues.$inferSelect;

export interface PublicVenue {
  venue: VenueRow;
  settings: Pick<
    OnlineBooking,
    | "allowedOrigins"
    | "services"
    | "weekdays"
    | "minPartySize"
    | "maxPartySize"
    | "leadTimeMinutes"
    | "maxAdvanceDays"
    | "selfServiceCutoffMinutes"
    | "maxOpenBookingsPerContact"
    | "confirmationMode"
    | "askConsent"
    | "locale"
    | "theme"
    | "privacyNoticeUrl"
    | "publicZones"
    | "showServiceNames"
    | "waitlistEnabled"
  >;
}

export interface PublicCreate {
  date: string;
  time: string;
  partySize: number;
  name: string;
  contact: string;
  consent: "unknown" | "granted";
  commentary: string;
  /** As sent, a string. Not yet checked against the venue's effective public zones. */
  zone?: string;
  /** ADR-0024: one of the seven lower-case codes, or absent. */
  locale?: string;
  challenge: FormChallenge;
  solution: string;
}

/** The venue a booking key names, or null for an unknown, malformed or disabled key, all alike. */
export async function resolveBookingKey(db: Db, bookingKey: string): Promise<PublicVenue | null> {
  if (!BOOKING_KEY.test(bookingKey)) return null;
  const row = (
    await db
      .select({ venue: venues, settings: venueOnlineBooking })
      .from(venueOnlineBooking)
      .innerJoin(venues, eq(venues.id, venueOnlineBooking.venueId))
      .where(and(eq(venueOnlineBooking.bookingKey, bookingKey), eq(venueOnlineBooking.enabled, true)))
      .limit(1)
  )[0];
  if (!row) return null;
  return { venue: row.venue, settings: { ...row.settings, theme: row.settings.theme as Theme } };
}

/** The venue a self-service link names, with its online settings whether online booking is on or off. */
export async function publicVenueOf(db: Db, venueId: string): Promise<PublicVenue | null> {
  const venue = (await db.select().from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  const settings = await getOnlineBooking(db, venueId);
  return venue && settings ? { venue, settings } : null;
}

export function rulesOf(settings: PublicVenue["settings"]): OnlineRules {
  return {
    services: settings.services,
    weekdays: settings.weekdays,
    minPartySize: settings.minPartySize,
    maxPartySize: settings.maxPartySize,
    leadTimeMinutes: settings.leadTimeMinutes,
    maxAdvanceDays: settings.maxAdvanceDays,
    maxOpenBookingsPerContact: settings.maxOpenBookingsPerContact,
  };
}

/** The public profile's address as one line (C64), or null while the profile is off or holds no street. */
export function publicAddress(venue: VenueRow): string | null {
  const street = venue.publicStreet?.trim();
  if (!venue.publicProfileEnabled || !street) return null;
  const city = [venue.publicPostalCode?.trim(), venue.publicLocality?.trim()].filter(Boolean).join(" ");
  return city ? `${street}, ${city}` : street;
}

export function venueView({ venue, settings }: PublicVenue) {
  return {
    name: venue.name,
    locale: settings.locale,
    theme: settings.theme,
    phone: venue.publicPhone,
    address: publicAddress(venue),
  };
}

/**
 * `linkResend` is whether the venue can mail a guest a link now (C51). The waitlist is open on top of that only
 * while its own setting is on (C68), since the join mails the leave link.
 */
export async function publicConfig(db: Db, target: PublicVenue, challenge: FormChallenge, linkResend: boolean) {
  const { venue, settings } = target;
  const online = applyChannel(
    venue,
    await db.select().from(services).where(eq(services.venueId, venue.id)),
    { kind: "public", rules: rulesOf(settings) },
  );
  const weekdays = [...new Set(online.serviceRows.flatMap((s) => s.days))].sort((a, b) => a - b);
  return {
    venue: venueView(target),
    minPartySize: settings.minPartySize,
    maxPartySize: settings.maxPartySize,
    weekdays,
    leadTimeMinutes: online.venue.leadTimeMinutes,
    maxAdvanceDays: online.venue.maxAdvanceDays,
    askConsent: settings.askConsent,
    confirmationMode: settings.confirmationMode,
    challenge,
    captcha: null,
    linkResend,
    privacyNoticeUrl: settings.privacyNoticeUrl,
    zones: await effectivePublicZones(db, venue.id, settings.publicZones),
    waitlistEnabled: linkResend && settings.waitlistEnabled,
  };
}

export function isPublicIdempotencyKey(value: string | undefined): value is string {
  return value !== undefined && UUID.test(value);
}

/** Public keys live apart from staff keys, so a public request can replay only a public request. */
export const storedKey = (key: string) => `public:${key.toLowerCase()}`;

export const isDate = isCalendarDate;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1;

const isConsentValue = (v: unknown): v is "unknown" | "granted" => v === "unknown" || v === "granted";

/** The fields a create may leave out, each valid when it is there. The honeypot has to be empty. */
function optionalCreateFieldsValid(body: Record<string, unknown>): boolean {
  if (body.zone !== undefined && typeof body.zone !== "string") return false;
  if (body.locale !== undefined && (typeof body.locale !== "string" || !(LOCALES as readonly string[]).includes(body.locale))) {
    return false;
  }
  if (body.honeypot !== undefined && body.honeypot !== "") return false;
  return body.commentary === undefined || isCommentary(body.commentary);
}

/** The guest of a create, trimmed, with the consent the venue lets it give. Null when it is not valid. */
function parseCreateGuest(guest: Record<string, unknown>, target: PublicVenue): Pick<PublicCreate, "name" | "contact" | "consent"> | null {
  if (Object.keys(guest).some((field) => !["name", "contact", "consent"].includes(field))) return null;
  const { name, contact, consent } = guest;
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 100) return null;
  if (typeof contact !== "string" || contact.length > 254) return null;
  if (!normalizeContact(contact, venueCountry(target.venue))) return null;
  if (consent !== undefined && !isConsentValue(consent)) return null;
  return {
    name: name.trim(),
    contact: contact.trim(),
    consent: target.settings.askConsent && consent === "granted" ? "granted" : "unknown",
  };
}

/**
 * Parses a public create body against the venue. Returns null for anything the contract answers with
 * `invalid_request`, the honeypot included, so every refusal looks the same.
 */
export function parsePublicCreate(body: unknown, target: PublicVenue): PublicCreate | null {
  if (!isObject(body) || Object.keys(body).some((field) => !CREATE_FIELDS.has(field)) || !isObject(body.guest)) return null;
  if (!optionalCreateFieldsValid(body)) return null;
  if (!isDate(body.date) || typeof body.time !== "string" || !TIME.test(body.time)) return null;
  if (!isPositiveInt(body.partySize)) return null;
  const guest = parseCreateGuest(body.guest, target);
  if (!guest) return null;
  const challenge = parseChallenge(body.challenge);
  if (!challenge || !isSolution(body.solution)) return null;
  return {
    date: body.date,
    time: body.time,
    partySize: body.partySize,
    ...guest,
    commentary: (body.commentary as string | undefined) ?? "",
    ...(body.zone !== undefined ? { zone: body.zone as string } : {}),
    ...(body.locale !== undefined ? { locale: body.locale as string } : {}),
    challenge,
    solution: body.solution,
  };
}

export interface SelfServiceModify {
  version: number;
  partySize?: number;
  commentary?: string;
  consent?: "unknown" | "granted";
}

/** The consent in a modify's `guest` object, undefined without one. Null when the object is not valid. */
function modifyConsent(guest: unknown): { consent: "unknown" | "granted" | undefined } | null {
  if (guest === undefined) return { consent: undefined };
  if (!isObject(guest) || Object.keys(guest).some((k) => k !== "consent")) return null;
  if (guest.consent !== undefined && !isConsentValue(guest.consent)) return null;
  return { consent: guest.consent };
}

/** Parses a guest modify body. Returns null for anything the contract answers with `invalid_request`, `denied` included. */
export function parseSelfServiceModify(body: unknown): SelfServiceModify | null {
  if (!isObject(body) || Object.keys(body).some((field) => !MODIFY_FIELDS.has(field))) return null;
  const { version, partySize, commentary, guest } = body;
  if (!isPositiveInt(version)) return null;
  if (partySize !== undefined && !isPositiveInt(partySize)) return null;
  if (commentary !== undefined && !isCommentary(commentary)) return null;
  const parsed = modifyConsent(guest);
  if (!parsed) return null;
  const { consent } = parsed;
  // An empty guest object is not an update; require at least one actionable field.
  if (partySize === undefined && commentary === undefined && consent === undefined) return null;
  return {
    version,
    partySize: partySize as number | undefined,
    commentary: commentary as string | undefined,
    consent,
  };
}

export function maskContact(contact: string): string {
  const at = contact.lastIndexOf("@");
  if (at > 0) return `${contact[0]}***${contact.slice(at)}`;
  const digits = contact.replace(/\D/g, "");
  return `***${digits.slice(-2)}`;
}

/** The guest view of one booking (`PublicReservation`). */
export async function guestView(db: Db, target: PublicVenue, reservationId: string) {
  const row = (
    await db
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, reservationId), eq(reservations.venueId, target.venue.id)))
      .limit(1)
  )[0];
  if (!row) return null;
  return {
    venue: venueView(target),
    date: row.date,
    time: formatTime(row.startsAt, target.venue.timezone),
    partySize: row.partySize,
    maxPartySize: target.settings.maxPartySize,
    status: row.status,
    version: row.version,
    guest: { name: row.guestName, contact: maskContact(row.guestContact.trim().toLowerCase()) },
    commentary: row.commentary,
    consent: row.consent,
    changeableUntil: new Date(row.startsAt.getTime() - target.settings.selfServiceCutoffMinutes * 60_000).toISOString(),
    cutoffMinutes: target.settings.selfServiceCutoffMinutes,
    linkExpiresAt: linkExpiry(row.endsAt).toISOString(),
  };
}
