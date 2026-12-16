import { t } from "@/i18n";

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
  privacyNoticeUrl: string | null;
  /** Zone names guests may pick online: empty, or 2 to 10 names (ADR-0021). */
  publicZones: string[];
  /** Whether the widget groups available times by service. */
  showServiceNames: boolean;
}

export interface OnlineBookingSaved extends OnlineBooking {
  warnings: { code: string; message: string; ratio?: number; palette?: "light" | "dark" }[];
}

export type OnlineBookingUpdate = Partial<
  Omit<OnlineBooking, "bookingKey" | "confirmationMode" | "askConsent" | "theme">
> & { theme?: Theme | null };

export const LOCALES = ["es", "en", "ca", "fr", "de", "it", "pt"] as const;
// Each language is named in itself, so these stay as they are in every language of the app.
export const LOCALE_NAMES: Record<(typeof LOCALES)[number], string> = {
  es: "Español", // i18n-ok
  en: "English", // i18n-ok
  ca: "Català", // i18n-ok
  fr: "Français", // i18n-ok
  de: "Deutsch", // i18n-ok
  it: "Italiano", // i18n-ok
  pt: "Português", // i18n-ok
};

export const COLOR_KEYS = ["primary", "onPrimary", "background", "surface", "text", "muted", "border"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export const FONTS = ["system", "serif", "rounded"] as const;
export type Font = (typeof FONTS)[number];

/** The theme tokens of ADR-0017 section 5. An absent key uses the widget's built-in value. */
export interface Theme {
  colors?: Partial<Record<ColorKey, string>>;
  /** The palette for a visitor in dark mode. Present, even empty, means the widget offers its dark look. */
  darkColors?: Partial<Record<ColorKey, string>>;
  radius?: number;
  font?: Font;
  /** The corner radius and font for a visitor in dark mode. Each falls back to `radius` or `font`. */
  darkRadius?: number;
  darkFont?: Font;
  logoUrl?: string | null;
}

/** The widget's built-in theme, as `apps/widget/src/styles.css` and `apps/widget/src/theme.ts` set it. */
export const DEFAULT_THEME = {
  colors: {
    primary: "#672654",
    onPrimary: "#ffffff",
    background: "#ffffff",
    surface: "#f5f3ef",
    text: "#1c1b19",
    muted: "#5c5852",
    border: "#cfcac1",
  },
  radius: 8,
  font: "system",
} as const satisfies Theme;

/** The widget's dark built-in colors, as the dark block of `apps/widget/src/styles.css` sets them. */
export const DEFAULT_DARK_COLORS: Record<ColorKey, string> = {
  primary: "#e6bfd9",
  onPrimary: "#33162a",
  background: "#181715",
  surface: "#262420",
  text: "#f1eee8",
  muted: "#a8a39b",
  border: "#4a4640",
};

export const FONT_STACKS: Record<Font, string> = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  rounded:
    'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT", "Arial Rounded MT Bold", Calibri, sans-serif',
};

export interface ThemeForm {
  colors: Record<ColorKey, string>;
  /** The dark palette as the form holds it, or null while the venue has none. */
  darkColors: Record<ColorKey, string> | null;
  /** Corner radius in dark mode as text. Empty means the same as in light mode. */
  darkRadius: string;
  radius: string;
  font: Font;
  /** Font in dark mode. Empty means the same as in light mode. */
  darkFont: Font | "";
  logoUrl: string;
}

export function themeToForm(theme: Theme): ThemeForm {
  return {
    colors: { ...DEFAULT_THEME.colors, ...theme.colors },
    // The switch is on for any part of a dark look, so a dark radius or font saved without colors is not lost.
    darkColors:
      theme.darkColors || theme.darkRadius !== undefined || theme.darkFont
        ? { ...DEFAULT_DARK_COLORS, ...theme.darkColors }
        : null,
    radius: String(theme.radius ?? DEFAULT_THEME.radius),
    darkRadius: theme.darkRadius === undefined ? "" : String(theme.darkRadius),
    font: theme.font ?? DEFAULT_THEME.font,
    darkFont: theme.darkFont ?? "",
    logoUrl: theme.logoUrl ?? "",
  };
}

export const defaultThemeForm = (): ThemeForm => themeToForm({});

const HEX = /^#[0-9a-f]{6}$/;

/** Whether the text holds whitespace or a control character (U+0000 to U+001F, or U+007F). */
function hasSpaceOrControl(text: string): boolean {
  if (/\s/.test(text)) return true;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** A logo address the API accepts: `https`, a host, no credentials, no spaces, up to 2048 characters. */
export function isLogoUrl(text: string): boolean {
  if (text.length > 2048 || hasSpaceOrControl(text)) return false;
  try {
    const u = new URL(text);
    return u.protocol === "https:" && u.hostname !== "" && u.username === "" && u.password === "";
  } catch {
    return false;
  }
}

/**
 * A privacy notice address the API accepts (C64): `https` in any case of the scheme, a host, no credentials, no
 * whitespace or control characters, up to 2048 characters.
 */
export function isPrivacyNoticeUrl(text: string): boolean {
  if (!/^https:\/\//i.test(text) || text.length > 2048 || hasSpaceOrControl(text)) return false;
  const authority = text.slice(8).split(/[/?#]/, 1)[0] ?? "";
  if (authority === "" || authority.includes("@")) return false;
  try {
    const u = new URL(text);
    return u.protocol === "https:" && u.hostname !== "" && u.username === "" && u.password === "";
  } catch {
    return false;
  }
}

type ColorMap = Partial<Record<ColorKey, string>>;

/** The colors that differ from the built-in ones, lowercased. */
function changedColors(colors: ColorMap | undefined, defaults: Record<ColorKey, string>): ColorMap {
  const changed: ColorMap = {};
  for (const k of COLOR_KEYS) {
    const c = colors?.[k]?.toLowerCase();
    if (c && c !== defaults[k]) changed[k] = c;
  }
  return changed;
}

/** The theme with every key that equals the built-in value left out, in a fixed key order. */
function compact(theme: Theme): Theme {
  const out: Theme = {};
  const colors = changedColors(theme.colors, DEFAULT_THEME.colors);
  if (Object.keys(colors).length > 0) out.colors = colors;
  // Any part of a dark look (colors, radius or font) means the widget offers dark mode, and that is kept even when
  // everything equals the built-in value, so it is written as a possibly empty `darkColors`.
  if (theme.darkColors !== undefined || theme.darkRadius !== undefined || theme.darkFont !== undefined) {
    out.darkColors = changedColors(theme.darkColors, DEFAULT_DARK_COLORS);
  }
  if (theme.radius !== undefined && theme.radius !== DEFAULT_THEME.radius) out.radius = theme.radius;
  if (theme.font !== undefined && theme.font !== DEFAULT_THEME.font) out.font = theme.font;
  // A dark radius or font equal to the light one says nothing, so it is left out.
  if (theme.darkRadius !== undefined && theme.darkRadius !== (theme.radius ?? DEFAULT_THEME.radius)) out.darkRadius = theme.darkRadius;
  if (theme.darkFont !== undefined && theme.darkFont !== (theme.font ?? DEFAULT_THEME.font)) out.darkFont = theme.darkFont;
  if (theme.logoUrl) out.logoUrl = theme.logoUrl;
  return out;
}

const hasBadColor = (colors: Record<ColorKey, string>) => COLOR_KEYS.some((k) => !HEX.test(colors[k].toLowerCase()));

/** Writes the errors of the theme form into `errors`. */
function checkTheme(form: ThemeForm, errors: FormErrors, radius: number | null | undefined, darkRadius: number | undefined): void {
  const darkRadiusText = form.darkRadius.trim();
  const logo = form.logoUrl.trim();
  if (radius == null) errors.themeRadius = t("onlinebooking.error.radius");
  if (form.darkColors && darkRadiusText !== "" && darkRadius === undefined) {
    errors.themeDarkRadius = t("onlinebooking.error.darkRadius");
  }
  if (logo !== "" && !isLogoUrl(logo)) errors.themeLogoUrl = t("onlinebooking.error.logoUrl");
  if (hasBadColor(form.colors)) errors.themeColors = t("onlinebooking.error.colors");
  if (form.darkColors && hasBadColor(form.darkColors)) errors.themeDarkColors = t("onlinebooking.error.colors");
}

/** The theme the form describes, or null after writing its errors into `errors`. */
function parseTheme(form: ThemeForm, errors: FormErrors): Theme | null {
  const radius = int(form.radius, 0, 24, false);
  const darkRadiusText = form.darkRadius.trim();
  const darkRadius = darkRadiusText === "" ? undefined : (int(darkRadiusText, 0, 24, false) ?? undefined);
  const logo = form.logoUrl.trim();
  const before = Object.keys(errors).length;
  checkTheme(form, errors, radius, darkRadius);
  if (Object.keys(errors).length > before) return null;
  const dark = form.darkColors;
  return compact({
    colors: form.colors,
    darkColors: dark ?? undefined,
    radius: radius ?? undefined,
    font: form.font,
    darkRadius: dark ? (darkRadius ?? undefined) : undefined,
    darkFont: dark && form.darkFont !== "" ? form.darkFont : undefined,
    logoUrl: logo || undefined,
  });
}

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/** Editable state as the form holds it: numbers as text, origins one per line. */
export interface OnlineBookingForm {
  enabled: boolean;
  /** Service names ticked. Null means every service. */
  services: string[] | null;
  weekdays: number[];
  minPartySize: string;
  maxPartySize: string;
  leadTimeMinutes: string;
  maxAdvanceDays: string;
  selfServiceCutoffMinutes: string;
  maxOpenBookingsPerContact: string;
  allowedOrigins: string;
  locale: string;
  privacyNoticeUrl: string;
  /** Zone names ticked, in the order ticked. */
  publicZones: string[];
  showServiceNames: boolean;
  theme: ThemeForm;
}

export type FormErrors = Partial<
  Record<Exclude<keyof OnlineBookingForm, "theme"> | "themeRadius" | "themeLogoUrl" | "themeColors" | "themeDarkColors" | "themeDarkRadius", string>
>;

export function toForm(s: OnlineBooking): OnlineBookingForm {
  return {
    enabled: s.enabled,
    services: s.services,
    weekdays: s.weekdays ?? ALL_DAYS,
    minPartySize: String(s.minPartySize),
    maxPartySize: String(s.maxPartySize),
    leadTimeMinutes: String(s.leadTimeMinutes),
    maxAdvanceDays: s.maxAdvanceDays === null ? "" : String(s.maxAdvanceDays),
    selfServiceCutoffMinutes: String(s.selfServiceCutoffMinutes),
    maxOpenBookingsPerContact:
      s.maxOpenBookingsPerContact === null ? "" : String(s.maxOpenBookingsPerContact),
    allowedOrigins: s.allowedOrigins.join("\n"),
    locale: s.locale,
    privacyNoticeUrl: s.privacyNoticeUrl ?? "",
    publicZones: s.publicZones ?? [],
    showServiceNames: s.showServiceNames ?? false,
    theme: themeToForm(s.theme),
  };
}

// The API check (`normalizeOrigin`), apart from the URL parse that also refuses `:443` and ports over 65535.
const ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::[0-9]{1,5})?$/;

function int(text: string, min: number, max: number, nullable: boolean): number | null | undefined {
  const t = text.trim();
  if (t === "") return nullable ? null : undefined;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= min && n <= max ? n : undefined;
}

function sameSet<T>(a: readonly T[] | null, b: readonly T[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Where a check writes what it finds: the error to show for a field, or the change to send. */
interface FormCheck {
  form: OnlineBookingForm;
  stored: OnlineBooking;
  errors: FormErrors;
  update: OnlineBookingUpdate;
}

function checkPartySizes({ form, stored, errors, update }: FormCheck): void {
  const min = int(form.minPartySize, 1, 100, false);
  const max = int(form.maxPartySize, 1, 100, false);
  if (min == null) errors.minPartySize = t("onlinebooking.error.partySize");
  if (max == null) errors.maxPartySize = t("onlinebooking.error.partySize");
  if (min != null && max != null && min > max) errors.maxPartySize = t("onlinebooking.error.partyOrder");
  if (min != null && min !== stored.minPartySize) update.minPartySize = min;
  if (max != null && max !== stored.maxPartySize) update.maxPartySize = max;
}

function checkTimings({ form, stored, errors, update }: FormCheck): void {
  const lead = int(form.leadTimeMinutes, 0, 10080, false);
  if (lead == null) errors.leadTimeMinutes = t("onlinebooking.error.minutes");
  else if (lead !== stored.leadTimeMinutes) update.leadTimeMinutes = lead;

  const advance = int(form.maxAdvanceDays, 0, 1000, true);
  if (advance === undefined) errors.maxAdvanceDays = t("onlinebooking.error.horizon");
  else if (advance !== stored.maxAdvanceDays) update.maxAdvanceDays = advance;

  const cutoff = int(form.selfServiceCutoffMinutes, 0, 10080, false);
  if (cutoff == null) errors.selfServiceCutoffMinutes = t("onlinebooking.error.minutes");
  else if (cutoff !== stored.selfServiceCutoffMinutes) update.selfServiceCutoffMinutes = cutoff;

  const open = int(form.maxOpenBookingsPerContact, 1, 20, true);
  if (open === undefined) errors.maxOpenBookingsPerContact = t("onlinebooking.error.openPerContact");
  else if (open !== stored.maxOpenBookingsPerContact) update.maxOpenBookingsPerContact = open;
}

function checkOrigins({ form, stored, errors, update }: FormCheck): void {
  const origins = form.allowedOrigins
    .split(/[\n,]/)
    .map((o) => o.trim().toLowerCase())
    .filter((o) => o !== "");
  if (origins.length > 10) errors.allowedOrigins = t("onlinebooking.error.originsMax");
  else if (origins.some((o) => !ORIGIN.test(o))) errors.allowedOrigins = t("onlinebooking.error.originsFormat");
  else if (!sameSet(origins, stored.allowedOrigins)) update.allowedOrigins = origins;
}

function checkWeekdays({ form, stored, errors, update }: FormCheck): void {
  if (form.weekdays.length === 0) {
    errors.weekdays = t("onlinebooking.error.weekdays");
    return;
  }
  const days = form.weekdays.length === 7 ? null : [...form.weekdays].sort((a, b) => a - b);
  if (!sameSet(days, stored.weekdays)) update.weekdays = days;
}

function checkServices({ form, stored, errors, update }: FormCheck, serviceNames: readonly string[]): void {
  if (form.services !== null && form.services.length === 0) {
    errors.services = t("onlinebooking.error.services");
    return;
  }
  const everyService =
    form.services !== null && serviceNames.length > 0 && serviceNames.every((n) => form.services?.includes(n));
  const services = everyService ? null : form.services;
  if (!sameSet(services, stored.services)) update.services = services;
}

function checkPrivacyNotice({ form, stored, errors, update }: FormCheck): void {
  const notice = form.privacyNoticeUrl.trim();
  if (notice !== "" && !isPrivacyNoticeUrl(notice)) errors.privacyNoticeUrl = t("onlinebooking.error.privacyUrl");
  else if (notice !== (stored.privacyNoticeUrl ?? "")) update.privacyNoticeUrl = notice === "" ? null : notice;
}

function checkPublicZones({ form, stored, errors, update }: FormCheck): void {
  if (form.publicZones.length === 1) errors.publicZones = t("onlinebooking.error.zonesOne");
  else if (form.publicZones.length > 10) errors.publicZones = t("onlinebooking.error.zonesMax");
  else if (!sameSet(form.publicZones, stored.publicZones ?? [])) update.publicZones = [...form.publicZones];
}

function checkLook({ form, stored, errors, update }: FormCheck): void {
  if (form.showServiceNames !== (stored.showServiceNames ?? false)) update.showServiceNames = form.showServiceNames;
  const theme = parseTheme(form.theme, errors);
  if (theme && JSON.stringify(theme) !== JSON.stringify(compact(stored.theme))) {
    update.theme = Object.keys(theme).length === 0 ? null : theme;
  }
}

/**
 * The fields that differ from the stored settings, as a partial PUT body.
 * `serviceNames` are all of the venue's services, so ticking every one sends null.
 */
export function parseForm(
  form: OnlineBookingForm,
  stored: OnlineBooking,
  serviceNames: readonly string[],
): { ok: true; update: OnlineBookingUpdate } | { ok: false; errors: FormErrors } {
  const errors: FormErrors = {};
  const update: OnlineBookingUpdate = {};
  const check: FormCheck = { form, stored, errors, update };

  if (form.enabled !== stored.enabled) update.enabled = form.enabled;
  checkPartySizes(check);
  checkTimings(check);
  checkOrigins(check);
  checkWeekdays(check);
  checkServices(check, serviceNames);
  if (form.locale !== stored.locale) update.locale = form.locale;
  checkPrivacyNotice(check);
  checkPublicZones(check);
  checkLook(check);

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, update };
}

// What a screen reader calls the booking frame on the restaurant's own website. Its listener is a guest, so it is
// written in the language the restaurant picked for its booking page, never in the language of the staff app.
const EMBED_TITLES: Record<(typeof LOCALES)[number], string> = {
  es: "Reserva una mesa", // i18n-ok
  en: "Book a table", // i18n-ok
  ca: "Reserva una taula", // i18n-ok
  fr: "Réserver une table", // i18n-ok
  de: "Tisch reservieren", // i18n-ok
  it: "Prenota un tavolo", // i18n-ok
  pt: "Reservar uma mesa", // i18n-ok
};

/** The frame's title in the booking page's language. English for a language this build does not know. */
export function embedTitle(locale: string): string {
  return (EMBED_TITLES as Record<string, string | undefined>)[locale] ?? EMBED_TITLES.en;
}

export function embedSnippet(origin: string, key: string, followDark = false, locale = "en"): string {
  const base = origin.trim().replace(/\/+$/, "");
  return `<iframe src="${base}/w/${key}${followDark ? "?scheme=auto" : ""}" title="${embedTitle(locale)}" width="100%" height="640" style="border:0" loading="lazy"></iframe>`;
}

/** The widget address as an origin without a trailing slash, or null when it is not one (http or https, no path). */
export function widgetOrigin(input: string): string | null {
  const t = input.trim().replace(/\/+$/, "");
  try {
    const u = new URL(t);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.origin !== t) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * The recommended snippet: `embed.js` adds an iframe that follows the widget's height. The script titles its frame
 * in English unless told otherwise, so any other language says its own.
 */
export function scriptSnippet(origin: string, key: string, followDark = false, locale = "en"): string {
  const base = origin.trim().replace(/\/+$/, "");
  const title = embedTitle(locale);
  return `<script src="${base}/w/embed.js" data-key="${key}"${title === EMBED_TITLES.en ? "" : ` data-title="${title}"`}${followDark ? ' data-scheme="auto"' : ""} async></script>`;
}
