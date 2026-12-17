import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { services, tables, venueOnlineBooking, venues } from "../db/schema";
import type { Db, DbTx } from "./venue";
import { isFrameAncestor } from "./widget-page";
import { contrast } from "./contrast";

export const LOCALES = ["es", "en", "ca", "fr", "de", "it", "pt"] as const;
export const FONTS = ["system", "serif", "rounded"] as const;
export const COLOR_KEYS = ["primary", "onPrimary", "background", "surface", "text", "muted", "border"] as const;
export const MAX_ORIGINS = 10;
const MAX_LOGO_URL = 2048;
const MAX_PUBLIC_ZONES = 10;
/** The widget's built-in text and background colors (`apps/widget/src/styles.css`), used for a key a theme leaves out. */
export const DEFAULT_TEXT = "#1c1b19";
export const DEFAULT_BACKGROUND = "#ffffff";
/** The same for the widget's dark built-in colors, used for a key a theme's `darkColors` leaves out. */
export const DEFAULT_DARK_TEXT = "#f1eee8";
export const DEFAULT_DARK_BACKGROUND = "#181715";

type ColorSet = Partial<Record<(typeof COLOR_KEYS)[number], string>>;

export interface Theme {
  colors?: ColorSet;
  /** The palette for a visitor in dark mode. Present, even empty, means the widget offers its dark look. */
  darkColors?: ColorSet;
  radius?: number;
  font?: (typeof FONTS)[number];
  /** The corner radius and the font for a visitor in dark mode. Each falls back to `radius` or `font`. */
  darkRadius?: number;
  darkFont?: (typeof FONTS)[number];
  logoUrl?: string;
}

export interface OnlineBooking {
  enabled: boolean;
  bookingKey: string | null;
  allowedOrigins: string[];
  services: string[] | null;
  weekdays: number[] | null;
  minPartySize: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxAdvanceDays: number | null;
  selfServiceCutoffMinutes: number;
  maxOpenBookingsPerContact: number | null;
  confirmationMode: string;
  askConsent: boolean;
  locale: string;
  theme: Theme;
  /** The venue's own privacy notice, as stored, or null. OpenCovers writes no legal text (ADR-0021, section 5). */
  privacyNoticeUrl: string | null;
  /** The table zones a guest may pick, as stored: none, or 2 to 10 names (ADR-0021, C66). See `effectivePublicZones`. */
  publicZones: string[];
  /** Whether availability names the service of each time (ADR-0021, C66). */
  showServiceNames: boolean;
  /** Whether guests may join the public waitlist for a date (ADR-0021, section 3, C68). See `waitlistOpen`. */
  waitlistEnabled: boolean;
}

export interface Warning {
  code: "low_contrast";
  message: string;
  ratio: number;
  /** The palette the contrast was measured in. */
  palette: "light" | "dark";
}

export type OnlineBookingInput = Partial<Omit<OnlineBooking, "bookingKey" | "theme">> & { theme?: Theme | null };

export type OnlineBookingResult =
  | { ok: true; settings: OnlineBooking; warnings: Warning[] }
  | { ok: false; code: "venue_not_found" | "online_booking_incomplete" | "invalid_request" };

type Row = typeof venueOnlineBooking.$inferSelect;

function defaults(): OnlineBooking {
  return {
    enabled: false,
    bookingKey: null,
    allowedOrigins: [],
    services: null,
    weekdays: null,
    minPartySize: 1,
    maxPartySize: 8,
    leadTimeMinutes: 0,
    maxAdvanceDays: null,
    selfServiceCutoffMinutes: 120,
    maxOpenBookingsPerContact: 2,
    confirmationMode: "auto",
    askConsent: false,
    locale: "es",
    theme: {},
    privacyNoticeUrl: null,
    publicZones: [],
    showServiceNames: false,
    waitlistEnabled: false,
  };
}

function viewOf(r: Row | undefined): OnlineBooking {
  if (!r) return defaults();
  return {
    enabled: r.enabled,
    bookingKey: r.bookingKey,
    allowedOrigins: r.allowedOrigins,
    services: r.services,
    weekdays: r.weekdays,
    minPartySize: r.minPartySize,
    maxPartySize: r.maxPartySize,
    leadTimeMinutes: r.leadTimeMinutes,
    maxAdvanceDays: r.maxAdvanceDays,
    selfServiceCutoffMinutes: r.selfServiceCutoffMinutes,
    maxOpenBookingsPerContact: r.maxOpenBookingsPerContact,
    confirmationMode: r.confirmationMode,
    askConsent: r.askConsent,
    locale: r.locale,
    theme: r.theme as Theme,
    privacyNoticeUrl: r.privacyNoticeUrl,
    publicZones: r.publicZones,
    showServiceNames: r.showServiceNames,
    waitlistEnabled: r.waitlistEnabled,
  };
}

export function newBookingKey(): string {
  return `pk_${randomBytes(16).toString("base64url")}`;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const intIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The origin in lower case when the value is exactly an `https` origin, as `new URL(v).origin` writes it. */
export function normalizeOrigin(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const origin = v.toLowerCase();
  if (!isFrameAncestor(origin)) return null;
  try {
    return new URL(origin).origin === origin ? origin : null;
  } catch {
    return null;
  }
}

/** Whether the text holds an ASCII control character (U+0000 to U+001F, or U+007F). */
function hasControl(value: string): boolean {
  return [...value].some((char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

/** URL normalizes raw whitespace/control characters, so reject them before using the platform parser.
 * The same rule applies to privacy notices and theme logos. A null result is not a valid URL.
 */
function parseHttpsUrl(value: unknown): URL | null {
  // Reject raw controls the URL parser can normalize.
  if (typeof value !== "string" || value.length > MAX_LOGO_URL || /\s/.test(value) || hasControl(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** Privacy notices additionally require an explicit HTTPS authority, not a normalized relative-looking URL. */
export function isPrivacyNoticeUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.toLowerCase().startsWith("https://")) return false;
  const authority = value.slice(8).split(/[/?#]/, 1)[0];
  return authority !== "" && !authority.includes("@") && parseHttpsUrl(value) !== null;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

function parseColors(val: unknown): ColorSet | null {
  if (!isObject(val)) return null;
  const colors: ColorSet = {};
  for (const [ck, cv] of Object.entries(val)) {
    if (!(COLOR_KEYS as readonly string[]).includes(ck)) return null;
    if (typeof cv !== "string" || !HEX.test(cv)) return null;
    colors[ck as (typeof COLOR_KEYS)[number]] = cv.toLowerCase();
  }
  return colors;
}

/** A value a field cannot take. Parsing the whole body then fails. */
const INVALID = Symbol("invalid");

const colorsField = (val: unknown) => parseColors(val) ?? INVALID;
const radiusField = (val: unknown) => (intIn(val, 0, 24) ? val : INVALID);
const fontField = (val: unknown) => (typeof val === "string" && (FONTS as readonly string[]).includes(val) ? val : INVALID);

/** A null logo is left out of the theme. */
function logoField(val: unknown): unknown {
  if (val === null) return undefined;
  return typeof val === "string" && parseHttpsUrl(val) ? val : INVALID;
}

/** Every theme field and its parser. A parser's `undefined` leaves the field out. */
const THEME_FIELDS = new Map<string, (val: unknown) => unknown>([
  ["colors", colorsField],
  ["darkColors", colorsField],
  ["radius", radiusField],
  ["darkRadius", radiusField],
  ["font", fontField],
  ["darkFont", fontField],
  ["logoUrl", logoField],
]);

function parseTheme(v: unknown): Theme | null {
  if (!isObject(v)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    const parse = THEME_FIELDS.get(k);
    const parsed = parse ? parse(val) : INVALID;
    if (parsed === INVALID) return null;
    if (parsed !== undefined) out[k] = parsed;
  }
  return out as Theme;
}

const INT_FIELDS = [
  ["minPartySize", 1, 100, false],
  ["maxPartySize", 1, 100, false],
  ["leadTimeMinutes", 0, 10080, false],
  ["maxAdvanceDays", 0, 1000, true],
  ["selfServiceCutoffMinutes", 0, 10080, false],
  ["maxOpenBookingsPerContact", 1, 20, true],
] as const;

const BOOLEAN_FIELDS = ["enabled", "askConsent", "showServiceNames", "waitlistEnabled"] as const;
const INPUT_FIELDS = new Set([
  ...BOOLEAN_FIELDS,
  ...INT_FIELDS.map(([name]) => name),
  "allowedOrigins", "services", "weekdays", "confirmationMode", "locale", "theme", "privacyNoticeUrl", "publicZones",
]);

function parseOrigins(v: unknown): unknown {
  if (!Array.isArray(v) || v.length > MAX_ORIGINS) return INVALID;
  const seen = new Set<string>();
  for (const o of v) {
    const n = normalizeOrigin(o);
    if (!n) return INVALID;
    seen.add(n);
  }
  return [...seen];
}

function parseServices(s: unknown): unknown {
  if (s === null) return null;
  if (Array.isArray(s) && s.length >= 1 && s.every((n) => typeof n === "string" && n !== "")) return [...new Set(s as string[])];
  return INVALID;
}

function parseWeekdays(w: unknown): unknown {
  if (w === null) return null;
  if (!Array.isArray(w) || w.length < 1 || w.length > 7 || !w.every((d) => intIn(d, 1, 7))) return INVALID;
  if (new Set(w).size !== w.length) return INVALID;
  return (w as number[]).slice().sort((a, b) => a - b);
}

function parsePublicZones(z: unknown): unknown {
  if (!Array.isArray(z) || z.length > MAX_PUBLIC_ZONES || z.length === 1) return INVALID;
  if (!z.every((n) => typeof n === "string" && n !== "") || new Set(z).size !== z.length) return INVALID;
  return z as string[];
}

/** Every settable field and its parser, in the order the parsed input lists them. */
const FIELD_PARSERS: [string, (v: unknown) => unknown][] = [
  ...BOOLEAN_FIELDS.map((key): [string, (v: unknown) => unknown] => [key, (v) => (typeof v === "boolean" ? v : INVALID)]),
  ["allowedOrigins", parseOrigins],
  ["services", parseServices],
  ["weekdays", parseWeekdays],
  ...INT_FIELDS.map(([key, min, max, nullable]): [string, (v: unknown) => unknown] => [
    key,
    (v) => {
      if (v === null && nullable) return null;
      return intIn(v, min, max) ? v : INVALID;
    },
  ]),
  ["confirmationMode", (v) => (v === "auto" ? "auto" : INVALID)],
  ["locale", (v) => (typeof v === "string" && (LOCALES as readonly string[]).includes(v) ? v : INVALID)],
  ["theme", (v) => (v === null ? null : (parseTheme(v) ?? INVALID))],
  ["privacyNoticeUrl", (v) => (v === null || isPrivacyNoticeUrl(v) ? v : INVALID)],
  ["publicZones", parsePublicZones],
];

/** Parses a request body. Returns null when invalid. Absent fields remain absent; null resets nullable settings. */
export function parseOnlineBookingInput(body: unknown): OnlineBookingInput | null {
  if (!isObject(body) || Object.keys(body).length === 0 || Object.keys(body).some((key) => !INPUT_FIELDS.has(key))) {
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const [key, parse] of FIELD_PARSERS) {
    if (body[key] === undefined) continue;
    const parsed = parse(body[key]);
    if (parsed === INVALID) return null;
    out[key] = parsed;
  }
  // Never report success for an update containing only read-only properties.
  return Object.keys(out).length > 0 ? (out as OnlineBookingInput) : null;
}

/**
 * Warns when the text color, as the widget shows it, has a contrast below WCAG AA against the background. The light
 * pair is always checked. The dark pair is checked only when the theme has `darkColors`, since without it the widget
 * uses its own dark colors.
 */
export function contrastWarnings(theme: Theme): Warning[] {
  const warnings: Warning[] = [];
  const light = contrast(theme.colors?.text ?? DEFAULT_TEXT, theme.colors?.background ?? DEFAULT_BACKGROUND);
  if (light < 4.5) {
    warnings.push({
      code: "low_contrast",
      message: `The text color has a contrast of ${light}:1 against the background color, below the 4.5:1 of WCAG AA.`,
      ratio: light,
      palette: "light",
    });
  }
  if (theme.darkColors) {
    const dark = contrast(
      theme.darkColors.text ?? DEFAULT_DARK_TEXT,
      theme.darkColors.background ?? DEFAULT_DARK_BACKGROUND,
    );
    if (dark < 4.5) {
      warnings.push({
        code: "low_contrast",
        message: `The dark text color has a contrast of ${dark}:1 against the dark background color, below the 4.5:1 of WCAG AA.`,
        ratio: dark,
        palette: "dark",
      });
    }
  }
  return warnings;
}

export async function getOnlineBooking(db: Db, venueId: string): Promise<OnlineBooking | null> {
  const v = (await db.select({ id: venues.id }).from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  if (!v) return null;
  const row = (await db.select().from(venueOnlineBooking).where(eq(venueOnlineBooking.venueId, venueId)).limit(1))[0];
  return viewOf(row);
}

async function lockVenue(tx: DbTx, venueId: string) {
  return (await tx.select().from(venues).where(eq(venues.id, venueId)).for("update").limit(1))[0];
}

async function current(tx: DbTx, venueId: string): Promise<OnlineBooking> {
  const row = (await tx.select().from(venueOnlineBooking).where(eq(venueOnlineBooking.venueId, venueId)).limit(1))[0];
  return viewOf(row);
}

async function store(tx: DbTx, venueId: string, s: OnlineBooking) {
  const { bookingKey, theme, ...rest } = s;
  const values = { ...rest, bookingKey, theme: theme as Record<string, unknown>, updatedAt: new Date() };
  await tx
    .insert(venueOnlineBooking)
    .values({ venueId, ...values })
    .onConflictDoUpdate({ target: venueOnlineBooking.venueId, set: values });
}

/** A new venue's booking language (off, no key yet): stored once, before any other setting exists. */
export async function seedBookingLocale(tx: DbTx, venueId: string, locale: string) {
  await store(tx, venueId, { ...defaults(), locale });
}

type ServiceDays = { name: string; days: number[] }[];

/** Whether every zone names the zone of one of the venue's own tables. */
async function zonesExist(tx: DbTx, venueId: string, names: string[]): Promise<boolean> {
  const zones = new Set((await tx.select({ zone: tables.zone }).from(tables).where(and(eq(tables.venueId, venueId), eq(tables.layoutOnly, false)))).map((t) => t.zone));
  return names.every((n) => zones.has(n));
}

/** Some service the settings offer runs on some weekday they offer. */
function hasBookableService(merged: OnlineBooking, rows: ServiceDays): boolean {
  const { weekdays } = merged;
  return rows.some(
    (r) =>
      (merged.services === null || merged.services.includes(r.name)) &&
      (weekdays === null || r.days.some((d) => weekdays.includes(d))),
  );
}

async function settingsAreValid(
  tx: DbTx,
  venue: typeof venues.$inferSelect,
  rest: Omit<OnlineBookingInput, "theme">,
  merged: OnlineBooking,
  rows: ServiceDays,
): Promise<boolean> {
  if (merged.minPartySize > merged.maxPartySize) return false;
  // The join sends an email, so the waitlist cannot be turned on while the venue's email is off (C68). Turning
  // email off later keeps the stored value; the public channel then reads the waitlist as off.
  if (rest.waitlistEnabled === true && !venue.notificationsEnabled) return false;
  if (merged.services?.some((n) => !rows.some((r) => r.name === n))) return false;
  // Only a list sent now is checked against the tables; a stored one that has since lost a zone stays (C66).
  if (rest.publicZones !== undefined && rest.publicZones.length > 0) return zonesExist(tx, venue.id, rest.publicZones);
  return true;
}

export async function setOnlineBooking(
  db: Db,
  venueId: string,
  input: OnlineBookingInput,
): Promise<OnlineBookingResult> {
  return db.transaction(async (tx): Promise<OnlineBookingResult> => {
    const venue = await lockVenue(tx, venueId);
    if (!venue) return { ok: false, code: "venue_not_found" };
    const { theme, ...rest } = input;
    const before = await current(tx, venueId);
    const merged: OnlineBooking = { ...before, ...rest };
    if (theme !== undefined) merged.theme = theme ?? {};
    const rows = await tx
      .select({ name: services.name, days: services.days })
      .from(services)
      .where(eq(services.venueId, venueId));
    if (!(await settingsAreValid(tx, venue, rest, merged, rows))) return { ok: false, code: "invalid_request" };
    if (merged.enabled) {
      if (venue.name.trim() === "" || !hasBookableService(merged, rows)) return { ok: false, code: "online_booking_incomplete" };
      merged.bookingKey ??= newBookingKey();
    }
    await store(tx, venueId, merged);
    return { ok: true, settings: merged, warnings: contrastWarnings(merged.theme) };
  });
}

export async function rotateBookingKey(db: Db, venueId: string): Promise<OnlineBookingResult> {
  return db.transaction(async (tx): Promise<OnlineBookingResult> => {
    if (!(await lockVenue(tx, venueId))) return { ok: false, code: "venue_not_found" };
    const settings = { ...(await current(tx, venueId)), bookingKey: newBookingKey() };
    await store(tx, venueId, settings);
    return { ok: true, settings, warnings: [] };
  });
}

/**
 * The stored public zones that are still the zone of at least one of the venue's tables, in the stored order, or
 * `[]` with fewer than two of them: the channel then behaves as if none were set (C66). A venue with nothing stored
 * costs no query.
 */
export async function effectivePublicZones(db: Db, venueId: string, stored: string[]): Promise<string[]> {
  if (stored.length < 2) return [];
  const rows = await db
    .selectDistinct({ zone: tables.zone })
    .from(tables)
    // An extra table is in the room only now and then, so its zone alone is none to offer.
    .where(and(eq(tables.venueId, venueId), eq(tables.layoutOnly, false)));
  const present = new Set(rows.map((r) => r.zone));
  const effective = stored.filter((n) => present.has(n));
  return effective.length >= 2 ? effective : [];
}
