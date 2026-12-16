import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));

vi.mock("../src/lib/mailer", async (original) => ({
  ...(await original<typeof import("../src/lib/mailer")>()),
  sendEmail: async (_key: string, _from: string, to: string, subject: string, text: string) => {
    mail.sent.push({ to, subject, text });
  },
}));

import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { sentEmails, services, tables, venueOnlineBooking, venues } from "../src/db/schema";
import { resolveEmailLocale } from "../src/lib/email-messages";
import { notifyReservation } from "../src/lib/notifications";
import { cancelReservation, createReservation } from "../src/lib/reservations";

async function seedVenue(venueId: string, notificationsEnabled = false) {
  await db
    .insert(venues)
    .values({ id: venueId, timezone: "Europe/Madrid", notificationsEnabled })
    .onConflictDoNothing();
  await db
    .insert(services)
    .values([{ venueId, name: "dinner", openStart: "19:00", openEnd: "23:00" }])
    .onConflictDoNothing();
  await db
    .insert(tables)
    .values([{ id: "1", venueId, name: "T1", seats: 2 }])
    .onConflictDoNothing();
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

describe("notifications", () => {
  it("sends nothing when notifications are disabled", async () => {
    await seedVenue("ntf-off");
    const res = await createReservation(
      db,
      "ntf-off",
      { date: "2026-11-12", time: "21:00", durationMinutes: 120, partySize: 2, tableIds: ["1"], guestContact: "guest@example.com" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    await notifyReservation(db, "ntf-off", res.id, res.version, "confirmation");
    expect(await db.select().from(sentEmails)).toHaveLength(0);
  });

  it("sends once per reservation and version", async () => {
    await seedVenue("ntf-on", true);
    const res = await createReservation(
      db,
      "ntf-on",
      { date: "2026-11-12", time: "21:00", durationMinutes: 120, partySize: 2, tableIds: ["1"], guestContact: "guest@example.com" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    await notifyReservation(db, "ntf-on", res.id, res.version, "confirmation");
    await notifyReservation(db, "ntf-on", res.id, res.version, "confirmation");

    const rows = await db
      .select()
      .from(sentEmails)
      .where(eq(sentEmails.reservationId, res.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("confirmation");
    expect(rows[0].version).toBe(1);
  });

  it("sends a new confirmation for a new version", async () => {
    await seedVenue("ntf-version", true);
    const res = await createReservation(
      db,
      "ntf-version",
      { date: "2026-11-12", time: "21:00", durationMinutes: 120, partySize: 2, tableIds: ["1"], guestContact: "guest@example.com" },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    await notifyReservation(db, "ntf-version", res.id, 1, "confirmation");
    await notifyReservation(db, "ntf-version", res.id, 2, "confirmation");

    const rows = await db
      .select()
      .from(sentEmails)
      .where(eq(sentEmails.reservationId, res.id));
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.version).sort()).toEqual([1, 2]);
  });
});

describe("the guest's stored locale in emails (ADR-0024, C67)", () => {
  const GUEST = "guest@example.com";
  const STAFF = "staff@restaurant.example";

  /** A venue with email on, a notice address, and its online-booking language. */
  async function seedLocaleVenue(venueId: string, venueLocale: string | null) {
    await seedVenue(venueId, true);
    await db.update(venues).set({ noticeAddress: STAFF }).where(eq(venues.id, venueId));
    if (venueLocale) await db.insert(venueOnlineBooking).values({ venueId, locale: venueLocale });
  }

  async function book(venueId: string, guestLocale: string | null) {
    const res = await createReservation(
      db,
      venueId,
      { date: "2026-11-12", time: "21:00", durationMinutes: 120, partySize: 2, tableIds: ["1"], guestContact: GUEST, guestLocale },
      "k1",
    );
    if (!res.ok) throw new Error("create failed");
    mail.sent.length = 0;
    return res;
  }

  const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);

  it("resolves the stored locale first, then the venue's, then es, and never throws", () => {
    expect(resolveEmailLocale("es", "en")).toBe("es");
    expect(resolveEmailLocale("en", "es")).toBe("en");
    expect(resolveEmailLocale(null, "fr")).toBe("fr");
    expect(resolveEmailLocale(undefined, undefined)).toBe("es");
    expect(resolveEmailLocale("xx", "fr")).toBe("fr");
    expect(resolveEmailLocale("xx", "yy")).toBe("es");
  });

  it("writes an English guest's confirmation and cancellation in English, in a restaurant that speaks Spanish", async () => {
    await seedLocaleVenue("ntf-en-guest", "es");
    const res = await book("ntf-en-guest", "en");
    await notifyReservation(db, "ntf-en-guest", res.id, res.version, "confirmation");
    expect(sentTo(GUEST)).toHaveLength(1);
    expect(sentTo(GUEST)[0]!.subject).toBe("Reservation confirmed: Thu, Nov 12, 21:00");
    expect(sentTo(GUEST)[0]!.text).toContain("Your reservation is confirmed");
    expect(sentTo(GUEST)[0]!.text).toContain("Day: Thursday, November 12");

    const cancelled = await cancelReservation(db, "ntf-en-guest", res.id, "k2", null);
    if (!cancelled.ok) throw new Error("cancel failed");
    await notifyReservation(db, "ntf-en-guest", res.id, cancelled.version, "cancellation");
    expect(sentTo(GUEST)).toHaveLength(2);
    expect(sentTo(GUEST)[1]!.subject).toBe("Reservation cancelled: Thu, Nov 12, 21:00");
    expect(sentTo(GUEST)[1]!.text).toContain("Your reservation is cancelled");
  });

  it("writes a French guest's confirmation in French", async () => {
    await seedLocaleVenue("ntf-fr-guest", "es");
    const res = await book("ntf-fr-guest", "fr");
    await notifyReservation(db, "ntf-fr-guest", res.id, res.version, "confirmation");
    expect(sentTo(GUEST)).toHaveLength(1);
    expect(sentTo(GUEST)[0]!.subject).toBe("Réservation confirmée : jeu. 12 nov., 21:00");
    expect(sentTo(GUEST)[0]!.text).toContain("Votre réservation est confirmée");
    expect(sentTo(GUEST)[0]!.text).toContain("Jour : jeudi 12 novembre");
  });

  it("uses the restaurant's language for a reservation with no stored language, and es when it never set one", async () => {
    await seedLocaleVenue("ntf-en-venue", "en");
    const staffMade = await book("ntf-en-venue", null);
    await notifyReservation(db, "ntf-en-venue", staffMade.id, staffMade.version, "confirmation");
    expect(sentTo(GUEST)[0]!.subject).toBe("Reservation confirmed: Thu, Nov 12, 21:00");

    await seedLocaleVenue("ntf-no-venue-locale", null);
    const plain = await book("ntf-no-venue-locale", null);
    await notifyReservation(db, "ntf-no-venue-locale", plain.id, plain.version, "confirmation");
    expect(sentTo(GUEST)[0]!.subject).toBe("Reserva confirmada: jue 12 nov, 21:00");
  });

  it("writes the restaurant's notice in the restaurant's language, never the guest's", async () => {
    await seedLocaleVenue("ntf-notice-es", "es");
    const french = await book("ntf-notice-es", "fr");
    await notifyReservation(db, "ntf-notice-es", french.id, french.version, "notice");
    expect(sentTo(STAFF)).toHaveLength(1);
    expect(sentTo(STAFF)[0]!.subject).toBe("Nueva reserva: 2 personas, jue 12 nov a las 21:00");
    expect(sentTo(STAFF)[0]!.text).toContain("Horario: dinner");

    await seedLocaleVenue("ntf-notice-en", "en");
    const spanish = await book("ntf-notice-en", "es");
    await notifyReservation(db, "ntf-notice-en", spanish.id, spanish.version, "notice");
    expect(sentTo(STAFF)[0]!.subject).toBe("New reservation: 2 guests, Thu, Nov 12 at 21:00");
    // The same reservation's mail to the guest is still in the guest's language.
    await notifyReservation(db, "ntf-notice-en", spanish.id, spanish.version, "confirmation");
    expect(sentTo(GUEST)[0]!.subject).toBe("Reserva confirmada: jue 12 nov, 21:00");
  });
});
