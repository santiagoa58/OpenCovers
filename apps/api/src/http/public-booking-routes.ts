import { Hono, type Context } from "hono";
import { db } from "../db/client";
import { findKey } from "../lib/idempotency";
import { canResend, parseResendEmail, resendLinks } from "../lib/link-resend";
import { notifyReservation } from "../lib/notifications";
import { WIDGET } from "../lib/origin";
import { effectivePublicZones } from "../lib/online-booking";
import {
  guestView,
  isDate as isPublicDate,
  isPublicIdempotencyKey,
  parsePublicCreate,
  parseSelfServiceModify,
  publicConfig,
  publicVenueOf,
  resolveBookingKey,
  rulesOf,
  storedKey,
} from "../lib/public-booking";
import { challengeConfigFromEnv, createChallengeVerifier, issueChallenge } from "../lib/public-challenge";
import {
  findWaitlistLink,
  joinableDate,
  joinWaitlist,
  leaveWaitlist,
  parseWaitlistJoin,
  sendJoinEmail,
  waitlistGuestView,
  waitlistOpen,
} from "../lib/public-waitlist";
import { cancelReservation, createReservation, modifyReservation, publicDays, publicTimes } from "../lib/reservations";
import { findLink, type Link } from "../lib/self-service";
import { addDays, localDateTime } from "../lib/time";
import { widgetOrigin, widgetServingFromEnv } from "../lib/widget-page";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export const publicBookingRoutes = new Hono<AppEnv>();

// The guest channel of ADR-0017. No credentials, no cookie, no session, no CORS: the widget calls these
// from its own origin, which proxies /v1/public to the API. A guest is not a principal.

const challengeConfig = challengeConfigFromEnv();
const challenges = createChallengeVerifier(challengeConfig);
const linkOrigin = widgetOrigin(widgetServingFromEnv());

// Self-service routes come before `/v1/public/:bookingKey`, which would otherwise read `self-service` as a key.
// The token names one reservation of one venue, so these routes take neither id.
const selfServiceToken = (c: Context<AppEnv>) => c.req.header("X-Self-Service-Token") as string | undefined;

async function guestAnswer(c: Context<AppEnv>, link: Link) {
  const target = await publicVenueOf(db, link.venueId);
  const view = target && (await guestView(db, target, link.reservationId));
  return view ? c.json(view) : sendError(c, "self_service_link_invalid");
}

publicBookingRoutes.get("/v1/public/self-service", async (c) => {
  const link = await findLink(db, selfServiceToken(c));
  if (!link || link.revokedAt) return sendError(c, "self_service_link_invalid");
  return guestAnswer(c, link);
});

publicBookingRoutes.post("/v1/public/self-service/modify", async (c) => {
  const key = c.req.header("Idempotency-Key");
  const input = parseSelfServiceModify(await c.req.json().catch(() => null));
  if (!isPublicIdempotencyKey(key) || !input) return sendError(c, "invalid_request");
  const link = await findLink(db, selfServiceToken(c));
  if (!link || link.revokedAt) return sendError(c, "self_service_link_invalid");
  const target = await publicVenueOf(db, link.venueId);
  if (!target) return sendError(c, "self_service_link_invalid");
  const { settings } = target;
  const result = await modifyReservation(
    db,
    link.venueId,
    link.reservationId,
    {
      partySize: input.partySize,
      commentary: input.commentary,
      consent: settings.askConsent ? input.consent : undefined,
      selfService: {
        linkId: link.id,
        cutoffMinutes: settings.selfServiceCutoffMinutes,
        version: input.version,
        rules: rulesOf(settings),
      },
      origin: WIDGET,
    },
    storedKey(key),
  );
  if (!result.ok) return sendError(c, result.code);
  if (input.partySize !== undefined && result.version !== input.version) {
    void notifyReservation(db, link.venueId, link.reservationId, result.version, "confirmation", { guestModify: true });
  }
  return guestAnswer(c, link);
});

publicBookingRoutes.post("/v1/public/self-service/cancel", async (c) => {
  const key = c.req.header("Idempotency-Key");
  if (!isPublicIdempotencyKey(key)) return sendError(c, "invalid_request");
  const link = await findLink(db, selfServiceToken(c));
  // A revoked link answers only a repeat of the cancel that revoked it (ADR-0017, amendment of 2026-11-17).
  if (!link || (link.revokedAt && link.cancelKey !== storedKey(key))) return sendError(c, "self_service_link_invalid");
  const target = await publicVenueOf(db, link.venueId);
  if (!target) return sendError(c, "self_service_link_invalid");
  const result = await cancelReservation(db, link.venueId, link.reservationId, storedKey(key), WIDGET, {
    linkId: link.id,
    cutoffMinutes: target.settings.selfServiceCutoffMinutes,
  });
  if (!result.ok) return sendError(c, result.code);
  const view = await guestView(db, target, link.reservationId);
  if (!view) return sendError(c, "self_service_link_invalid");
  if (!link.revokedAt) void notifyReservation(db, link.venueId, link.reservationId, view.version, "cancellation");
  return c.json(view);
});

// The public waitlist of ADR-0021, section 3. Like the self-service routes, the entry routes take the waitlist token
// only, and sit above `/v1/public/:bookingKey`. Every failure of a token reads the same (C74).
async function waitlistAnswer(c: Context<AppEnv>, venueId: string, entryId: string) {
  const target = await publicVenueOf(db, venueId);
  const view = target && (await waitlistGuestView(db, target, entryId));
  return view ? c.json(view) : sendError(c, "self_service_link_invalid");
}

publicBookingRoutes.get("/v1/public/waitlist-entry", async (c) => {
  const link = await findWaitlistLink(db, selfServiceToken(c));
  if (!link || link.revokedAt) return sendError(c, "self_service_link_invalid");
  return waitlistAnswer(c, link.venueId, link.entryId);
});

publicBookingRoutes.post("/v1/public/waitlist-entry/leave", async (c) => {
  const key = c.req.header("Idempotency-Key");
  if (!isPublicIdempotencyKey(key)) return sendError(c, "invalid_request");
  const link = await findWaitlistLink(db, selfServiceToken(c));
  // A revoked link answers only a repeat of the leave that revoked it (C75).
  if (!link || (link.revokedAt && link.leaveKey !== storedKey(key))) return sendError(c, "self_service_link_invalid");
  const result = await leaveWaitlist(db, link, storedKey(key));
  if (!result.ok) return sendError(c, result.code);
  return waitlistAnswer(c, link.venueId, link.entryId);
});

publicBookingRoutes.get("/v1/public/:bookingKey", async (c) => {
  const bookingKey = c.req.param("bookingKey");
  const target = await resolveBookingKey(db, bookingKey);
  if (!target) return sendError(c, "venue_not_found");
  const challenge = issueChallenge(challengeConfig, bookingKey);
  return c.json(await publicConfig(db, target, challenge, canResend(target.venue, linkOrigin)));
});

// A lost link (ADR-0017 stage 12). The answer is the same whatever the address matches, and it is sent before
// any lookup of the address: the work starts on a later turn of the event loop.
publicBookingRoutes.post("/v1/public/:bookingKey/self-service/resend", async (c) => {
  const target = await resolveBookingKey(db, c.req.param("bookingKey"));
  if (!target) return sendError(c, "venue_not_found");
  const email = parseResendEmail(await c.req.json().catch(() => null));
  if (!email) return sendError(c, "invalid_request");
  setImmediate(() => void resendLinks(db, target, email, linkOrigin));
  return c.json({ accepted: true }, 202);
});

publicBookingRoutes.get("/v1/public/:bookingKey/availability", async (c) => {
  const target = await resolveBookingKey(db, c.req.param("bookingKey"));
  if (!target) return sendError(c, "venue_not_found");
  const date = c.req.query("date");
  const rawParty = c.req.query("partySize") ?? "";
  if (!isPublicDate(date) || !/^[1-9]\d{0,5}$/.test(rawParty)) return sendError(c, "invalid_request");
  const partySize = Number(rawParty);
  const { publicZones, showServiceNames } = target.settings;
  // A venue with nothing stored takes the old path: no extra query, no extra evaluation, the same answer (C66).
  const zones = await effectivePublicZones(db, target.venue.id, publicZones);
  const zone = c.req.query("zone");
  if (zone !== undefined && !zones.includes(zone)) return sendError(c, "invalid_request");
  const extras = zones.length > 0 || showServiceNames ? { zones, zone, showServiceNames } : undefined;
  const { times, reason, slots } = await publicTimes(
    db,
    target.venue.id,
    date,
    partySize,
    rulesOf(target.settings),
    extras,
  );
  return c.json({ date, partySize, times, reason, ...(slots ? { slots } : {}) });
});

// The status of each date for a party (ADR-0021, C63). It takes no `zone` (C66): a stray `zone` query is ignored,
// since a day is `available` when a create without a zone could book. One venue lookup, then the availability rules per date.
publicBookingRoutes.get("/v1/public/:bookingKey/days", async (c) => {
  const target = await resolveBookingKey(db, c.req.param("bookingKey"));
  if (!target) return sendError(c, "venue_not_found");
  const rawParty = c.req.query("partySize") ?? "";
  const rawDays = c.req.query("days");
  const rawFrom = c.req.query("from");
  if (!/^[1-9]\d{0,5}$/.test(rawParty)) return sendError(c, "invalid_request");
  if (rawDays !== undefined && !/^([1-9]|1[0-4])$/.test(rawDays)) return sendError(c, "invalid_request");
  if (rawFrom !== undefined && !isPublicDate(rawFrom)) return sendError(c, "invalid_request");
  const partySize = Number(rawParty);
  const { minPartySize, maxPartySize } = target.settings;
  if (partySize < minPartySize || partySize > maxPartySize) return sendError(c, "invalid_request");
  const from = rawFrom ?? localDateTime(new Date(), target.venue.timezone).date;
  const dates = Array.from({ length: rawDays === undefined ? 12 : Number(rawDays) }, (_, i) => addDays(from, i));
  return c.json({
    from,
    partySize,
    days: await publicDays(db, target.venue.id, dates, partySize, rulesOf(target.settings)),
  });
});

publicBookingRoutes.post("/v1/public/:bookingKey/reservations", async (c) => {
  const bookingKey = c.req.param("bookingKey");
  const target = await resolveBookingKey(db, bookingKey);
  if (!target) return sendError(c, "venue_not_found");
  const key = c.req.header("Idempotency-Key");
  if (!isPublicIdempotencyKey(key)) return sendError(c, "invalid_request");
  const input = parsePublicCreate(await c.req.json().catch(() => null), target);
  if (!input) return sendError(c, "invalid_request");
  const venueId = target.venue.id;
  if (
    input.zone !== undefined &&
    !(await effectivePublicZones(db, venueId, target.settings.publicZones)).includes(input.zone)
  ) {
    return sendError(c, "invalid_request");
  }
  const replay = await findKey(db, venueId, storedKey(key));
  if (!replay && !challenges.verify(bookingKey, input.challenge, input.solution, key)) {
    return sendError(c, "invalid_request");
  }
  const result = await createReservation(
    db,
    venueId,
    {
      date: input.date,
      time: input.time,
      partySize: input.partySize,
      guestName: input.name,
      guestContact: input.contact,
      consent: input.consent,
      commentary: input.commentary,
      zone: input.zone,
      bookedVia: "widget",
      basis: "service",
      ownerPrincipal: "widget",
      guestLocale: input.locale ?? null,
      channel: { kind: "public", rules: rulesOf(target.settings) },
      origin: WIDGET,
    },
    storedKey(key),
  );
  if (!result.ok) return sendError(c, result.code);
  if (!replay) {
    void notifyReservation(db, venueId, result.id, result.version, "confirmation");
    void notifyReservation(db, venueId, result.id, result.version, "notice");
  }
  const reservation = await guestView(db, target, result.id);
  if (!reservation) return sendError(c, "reservation_not_found");
  return c.json({ reservation, selfServiceToken: result.selfServiceToken ?? null });
});

// The waitlist join (ADR-0021, section 3, C69 to C73). The checks run in the create's order: the key, the body, a
// replay (which needs no challenge), the challenge, then whether the waitlist and the date take joins. The caps and
// the blocklist run inside the write. The email goes after the commit and never changes the answer.
publicBookingRoutes.post("/v1/public/:bookingKey/waitlist", async (c) => {
  const bookingKey = c.req.param("bookingKey");
  const target = await resolveBookingKey(db, bookingKey);
  if (!target) return sendError(c, "venue_not_found");
  const key = c.req.header("Idempotency-Key");
  if (!isPublicIdempotencyKey(key)) return sendError(c, "invalid_request");
  const input = parseWaitlistJoin(await c.req.json().catch(() => null), target);
  if (!input) return sendError(c, "invalid_request");
  const venueId = target.venue.id;
  const replay = await findKey(db, venueId, storedKey(key));
  if (!replay) {
    if (!challenges.verify(bookingKey, input.challenge, input.solution, key)) return sendError(c, "invalid_request");
    if (!waitlistOpen(target, linkOrigin) || !(await joinableDate(db, target, input.date, input.partySize))) {
      return sendError(c, "waitlist_unavailable");
    }
  }
  const result = await joinWaitlist(db, target, input, storedKey(key));
  if (!result.ok) return sendError(c, result.code);
  if (result.token) void sendJoinEmail(db, target, input, result.token, linkOrigin);
  const entry = await waitlistGuestView(db, target, result.entryId);
  if (!entry) return sendError(c, "invalid_request");
  return c.json({ entry, waitlistToken: result.token });
});
