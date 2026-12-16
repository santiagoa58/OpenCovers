import { describe, expect, it } from "vitest";
import {
  capitalized,
  EMAIL_CATALOGS,
  FALLBACK_EMAIL_LOCALE,
  formatEmailDate,
  formatEmailDay,
  formatEmailDayShort,
  message,
  partyLabel,
  resolveEmailLocale,
  slotNames,
} from "../src/lib/email-messages";
import { DEFAULT_ACCENT } from "../src/lib/email-layout";
import { emailVenue } from "../src/lib/email-venue";
import { icsUid } from "../src/lib/ics";
import { buildEmail, buildLinkEmail, buildWaitlistJoinEmail, MAX_SUBJECT_LENGTH } from "../src/lib/mailer";
import { LOCALES } from "../src/lib/online-booking";
import { parseIcs } from "./ics-parse";

// Withdrawing a language is deleting its entry from EMAIL_CATALOGS, so the parity and fallback tests read the shipped
// set, never a fixed list. The tests that name a language say what its guests read today.
const shipped = Object.keys(EMAIL_CATALOGS);
const unshipped = LOCALES.find((l) => !shipped.includes(l)) ?? "xx";

describe("email catalogs (ADR-0024)", () => {
  it("ship es, and only locales the API accepts", () => {
    expect(shipped).toContain("es");
    expect(LOCALES as readonly string[]).toEqual(expect.arrayContaining(shipped));
  });

  it.each(shipped)("%s has the ids and the slots of es", (locale) => {
    const es = EMAIL_CATALOGS.es;
    const catalog = EMAIL_CATALOGS[locale];
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(es).sort());
    for (const id of Object.keys(es) as (keyof typeof es)[]) {
      expect(catalog[id].trim(), `${locale} ${id}`).not.toBe("");
      expect(slotNames(catalog[id]), `${locale} ${id}`).toEqual(slotNames(es[id]));
    }
  });

  it.each(shipped)("%s has no long dash in a subject and no guest-typed slot anywhere", (locale) => {
    for (const [id, text] of Object.entries(EMAIL_CATALOGS[locale])) {
      if (id.includes(".subject")) expect(text, id).not.toContain("—");
      expect(slotNames(text), id).not.toContain("guestName");
    }
  });

  it("has a catalog for every language the booking page speaks (ADR-0024, amendment of 2026-12-16)", () => {
    // A language withdrawn on purpose leaves this list: its guests then read the restaurant's language, then es.
    expect([...shipped].sort()).toEqual([...LOCALES].sort());
  });

  it.each(shipped.filter((l) => l !== "es"))("%s is its own text, not a copy of es", (locale) => {
    const es = EMAIL_CATALOGS.es;
    const catalog = EMAIL_CATALOGS[locale];
    // Whole sentences, where two languages never coincide: a row label or a file name may.
    for (const id of ["confirmation.heading", "confirmation.change", "cancellation.again", "link.outro", "waitlist.lead", "footer.why"] as const) {
      expect(catalog[id], `${locale} ${id}`).not.toBe(es[id]);
    }
  });
});

// What a guest of each language reads. 2026-12-01 is a Tuesday.
const SAMPLE: Record<string, { subject: string; day: string; short: string; one: string; four: string; heading: string }> = {
  es: { subject: "Reserva confirmada en Casa Paco: mar 1 dic, 20:30", day: "martes 1 de diciembre", short: "mar 1 dic", one: "1 persona", four: "4 personas", heading: "Tu reserva está confirmada" },
  en: { subject: "Reservation confirmed at Casa Paco: Tue, Dec 1, 20:30", day: "Tuesday, December 1", short: "Tue, Dec 1", one: "1 guest", four: "4 guests", heading: "Your reservation is confirmed" },
  ca: { subject: "Reserva confirmada a Casa Paco: dt., 1 de des., 20:30", day: "dimarts, 1 de desembre", short: "dt., 1 de des.", one: "1 persona", four: "4 persones", heading: "La teva reserva està confirmada" },
  fr: { subject: "Réservation confirmée chez Casa Paco : mar. 1 déc., 20:30", day: "mardi 1 décembre", short: "mar. 1 déc.", one: "1 personne", four: "4 personnes", heading: "Votre réservation est confirmée" },
  de: { subject: "Reservierung bestätigt bei Casa Paco: Di., 1. Dez., 20:30", day: "Dienstag, 1. Dezember", short: "Di., 1. Dez.", one: "1 Person", four: "4 Personen", heading: "Deine Reservierung ist bestätigt" },
  it: { subject: "Prenotazione da Casa Paco confermata: mar 1 dic, 20:30", day: "martedì 1 dicembre", short: "mar 1 dic", one: "1 persona", four: "4 persone", heading: "La tua prenotazione è confermata" },
  pt: { subject: "Reserva confirmada em Casa Paco: ter., 1 de dez., 20:30", day: "terça-feira, 1 de dezembro", short: "ter., 1 de dez.", one: "1 pessoa", four: "4 pessoas", heading: "A sua reserva está confirmada" },
};

describe("each language's own email", () => {
  const venue = emailVenue({ name: "Casa Paco", publicStreet: "Calle Mayor 12", publicLocality: "Madrid", publicPostalCode: "28013", publicPhone: "+34 910 000 000" });
  const booking = (version: number) => ({
    uid: icsUid("v1", "r1"),
    version,
    startsAt: new Date("2026-12-01T19:30:00Z"),
    endsAt: new Date("2026-12-01T21:30:00Z"),
  });
  const c = { date: "2026-12-01", time: "20:30", partySize: 4, service: "Cena", venue, booking: booking(1), now: new Date("2026-11-20T10:00:00Z") };
  const pinned = shipped.filter((l) => Object.hasOwn(SAMPLE, l));

  it("pins a sample for every shipped language", () => {
    expect(pinned).toEqual(shipped);
  });

  it("an English guest gets the confirmation, the change and the cancellation in English", () => {
    const mail = buildEmail("confirmation", c, "en");
    expect(mail.subject).toBe("Reservation confirmed at Casa Paco: Tue, Dec 1, 20:30");
    expect(mail.text).toContain("Your reservation is confirmed");
    expect(mail.text).toContain("You have a table at Casa Paco for 4 guests. See you then.");
    expect(mail.text).toContain("Day: Tuesday, December 1\nTime: 20:30\nGuests: 4\n");
    expect(mail.text).toContain("Get directions");
    expect(mail.text).toContain("Add to calendar");
    expect(mail.html).toContain('<html lang="en"');
    expect(buildEmail("confirmation", { ...c, booking: booking(2) }, "en").subject).toBe("Reservation changed at Casa Paco: Tue, Dec 1, 20:30");
    const cancel = buildEmail("cancellation", { ...c, booking: booking(3) }, "en");
    expect(cancel.subject).toBe("Reservation cancelled at Casa Paco: Tue, Dec 1, 20:30");
    expect(cancel.text).toContain("We've cancelled your reservation at Casa Paco.");
    for (const part of [mail.subject, mail.text, cancel.text]) expect(part).not.toMatch(/reserva\b|Tienes|Día|personas/);
  });

  it("a French guest gets the confirmation and the cancellation in French", () => {
    const mail = buildEmail("confirmation", c, "fr");
    expect(mail.subject).toBe("Réservation confirmée chez Casa Paco : mar. 1 déc., 20:30");
    expect(mail.text).toContain("Votre réservation est confirmée");
    expect(mail.text).toContain("Votre table chez Casa Paco est réservée pour 4 personnes. À bientôt.");
    expect(mail.text).toContain("Jour : mardi 1 décembre\nHeure : 20:30\nPersonnes : 4\n");
    expect(mail.html).toContain('<html lang="fr"');
    const cancel = buildEmail("cancellation", { ...c, booking: booking(3) }, "fr");
    expect(cancel.subject).toBe("Réservation annulée chez Casa Paco : mar. 1 déc., 20:30");
    expect(cancel.text).toContain("Nous avons annulé votre réservation chez Casa Paco.");
    for (const part of [mail.subject, mail.text, cancel.text]) expect(part).not.toMatch(/reserva\b|Tienes|Día|personas/);
  });

  it.each(pinned)("%s writes the subject, the day, the short day and the party in its own words", (locale) => {
    const want = SAMPLE[locale]!;
    const mail = buildEmail("confirmation", c, locale);
    expect(mail.subject).toBe(want.subject);
    expect(mail.text).toContain(want.heading);
    expect(formatEmailDay("2026-12-01", locale)).toBe(want.day);
    expect(formatEmailDayShort("2026-12-01", locale)).toBe(want.short);
    expect(partyLabel(locale, 1)).toBe(want.one);
    expect(partyLabel(locale, 4)).toBe(want.four);
    expect(mail.text).toContain(want.day);
    expect(mail.text).toContain(want.four);
  });

  it.each(shipped)("%s names the calendar file, the entry and its reminder in its own words", (locale) => {
    const confirmed = buildEmail("confirmation", c, locale);
    const cancelled = buildEmail("cancellation", { ...c, booking: booking(3) }, locale);
    expect(confirmed.attachments[0]!.filename).toBe(EMAIL_CATALOGS[locale]!["ics.file"]);
    expect(cancelled.attachments[0]!.filename).toBe(EMAIL_CATALOGS[locale]!["ics.fileCancelled"]);
    for (const mail of [confirmed, cancelled]) expect(mail.attachments[0]!.filename).toMatch(/^[a-z]+(-[a-z]+)*\.ics$/);
    const ics = parseIcs(Buffer.from(confirmed.attachments[0]!.content, "base64").toString("utf8"));
    const summary = message(locale, "ics.summary", { venue: "Casa Paco" });
    expect(ics.get("SUMMARY")).toBe(summary);
    expect(ics.get("DESCRIPTION")).toBe(message(locale, "ics.description", { party: partyLabel(locale, 4) }));
    expect(ics.alarm.find((p) => p.name === "DESCRIPTION")?.value).toBe(message(locale, "ics.alarm", { time: "20:30" }));
    const gone = parseIcs(Buffer.from(cancelled.attachments[0]!.content, "base64").toString("utf8"));
    expect(gone.get("SUMMARY")).toBe(message(locale, "ics.cancelled", { summary }));
    // The "add to calendar" link carries the same title.
    expect(confirmed.html.replace(/&amp;/g, "&")).toContain(`text=${new URLSearchParams({ t: summary }).toString().slice(2)}`);
  });

  it.each(shipped)("%s leaves the opening hours' name out of a mail to the guest and keeps it in the restaurant's notice", (locale) => {
    const label = EMAIL_CATALOGS[locale]!["row.service"];
    for (const mail of [buildEmail("confirmation", c, locale), buildEmail("confirmation", { ...c, booking: booking(2) }, locale), buildEmail("cancellation", { ...c, booking: booking(3) }, locale)]) {
      const ics = mail.attachments.map((a) => Buffer.from(a.content, "base64").toString("utf8")).join("");
      for (const part of [mail.subject, mail.text, mail.html, ics]) expect(part).not.toContain("Cena");
      expect(mail.text).not.toMatch(new RegExp(`^${label} ?:`, "m"));
    }
    const notice = buildEmail("notice", c, locale);
    expect(notice.text).toMatch(new RegExp(`^${label} ?: Cena$`, "m"));
    expect(buildEmail("notice", { ...c, service: "  " }, locale).text).not.toMatch(new RegExp(`^${label} ?:`, "m"));
  });

  it.each(shipped)("%s starts the inbox preview with a capital, also when the day comes first", (locale) => {
    const preheader = (html: string) => (/<div style="display:none;[^"]*">([^<&]*)/.exec(html)?.[1] ?? "").trim();
    const mails = [
      buildEmail("confirmation", c, locale),
      buildEmail("cancellation", { ...c, booking: booking(3) }, locale),
      buildWaitlistJoinEmail({ date: "2026-12-01", window: null, partySize: 2, url: "https://x.test/r/waitlist#t" }, locale, venue),
    ];
    for (const mail of mails) {
      const first = [...preheader(mail.html)][0]!;
      expect(first, preheader(mail.html)).toBe(first.toLocaleUpperCase(locale));
      expect(first).toMatch(/\p{Lu}/u);
    }
  });

  it.each(shipped)("%s keeps every subject within the limit on every day of the year", (locale) => {
    const long = emailVenue({ name: "Restaurante Casa de Comidas El Rincón de la Abuela Paca y Familia", publicStreet: null, publicLocality: null, publicPostalCode: null, publicPhone: null });
    for (let day = 0; day < 365; day += 1) {
      const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
      const big = { ...c, date, time: "20:30", partySize: 100, booking: undefined };
      const subjects = [
        buildEmail("notice", big, locale).subject,
        buildEmail("confirmation", { ...big, venue: long }, locale).subject,
        buildEmail("cancellation", { ...big, venue: long }, locale).subject,
        buildEmail("confirmation", { ...big, venue: long, booking: booking(2) }, locale).subject,
        buildWaitlistJoinEmail({ date, window: null, partySize: 100, url: "https://x.test/r/waitlist#t" }, locale, long).subject,
      ];
      for (const subject of subjects) {
        expect(subject.length, subject).toBeLessThanOrEqual(MAX_SUBJECT_LENGTH);
        // The cut takes letters from the restaurant's name, never the day.
        expect(subject, subject).toContain(formatEmailDayShort(date, locale));
      }
    }
  });

  it("capitalizes one letter and leaves the rest as written", () => {
    expect(capitalized("martes 1 de diciembre a las 20:30", "es")).toBe("Martes 1 de diciembre a las 20:30");
    expect(capitalized("Tuesday", "en")).toBe("Tuesday");
    expect(capitalized("", "es")).toBe("");
    expect(() => capitalized("día", "!!bad!!")).not.toThrow();
  });
});

describe("resolveEmailLocale", () => {
  it("takes the stored locale when it ships, else the venue's, else es", () => {
    for (const l of shipped) expect(resolveEmailLocale(l, "zz")).toBe(l);
    for (const l of shipped) expect(resolveEmailLocale(unshipped, l)).toBe(l);
    for (const l of shipped) expect(resolveEmailLocale(null, l)).toBe(l);
    // The guest's language wins over the restaurant's, in both directions.
    expect(resolveEmailLocale("en", "es")).toBe("en");
    expect(resolveEmailLocale("fr", "en")).toBe("fr");
    expect(resolveEmailLocale("es", "de")).toBe("es");
    // A code with no catalog falls to the restaurant's language before es.
    expect(resolveEmailLocale("xx", "fr")).toBe("fr");
    expect(resolveEmailLocale("xx", "yy")).toBe(FALLBACK_EMAIL_LOCALE);
    expect(resolveEmailLocale(unshipped, unshipped)).toBe(FALLBACK_EMAIL_LOCALE);
    expect(resolveEmailLocale(null, null)).toBe(FALLBACK_EMAIL_LOCALE);
    expect(resolveEmailLocale(undefined, undefined)).toBe(FALLBACK_EMAIL_LOCALE);
  });

  it("never throws on odd input", () => {
    for (const odd of ["", "__proto__", "constructor", "toString", "en-GB", "EN", "\u0000"]) {
      expect(resolveEmailLocale(odd, odd)).toBe(FALLBACK_EMAIL_LOCALE);
    }
  });

  it("builds emails for a locale without a catalog, in es", () => {
    const c = { date: "2026-12-24", time: "21:00", partySize: 4, service: "" };
    for (const kind of ["confirmation", "cancellation", "notice"] as const) {
      expect(() => buildEmail(kind, c, unshipped)).not.toThrow();
      expect(buildEmail(kind, c, unshipped)).toEqual(buildEmail(kind, c, "es"));
    }
    const lines = [{ date: "2026-12-24", time: "21:00", partySize: 4, url: "https://x.test/r#t" }];
    expect(buildLinkEmail(lines, "__proto__")).toEqual(buildLinkEmail(lines, "es"));
  });
});

describe("formatEmailDate", () => {
  it("keeps the calendar day, whatever the process timezone", () => {
    for (const locale of shipped) {
      const text = formatEmailDate("2026-03-01", locale);
      expect(text).toMatch(/\b1\b/);
      expect(text).toContain("2026");
      expect(formatEmailDate("2026-12-31", locale)).toMatch(/\b31\b/);
      expect(formatEmailDate("2026-01-01", locale)).toMatch(/\b1\b/);
    }
  });

  it("writes es dates in Spanish and never throws", () => {
    expect(formatEmailDate("2026-11-20", "es")).toBe("viernes, 20 de noviembre de 2026");
    expect(formatEmailDay("2026-12-01", "es")).toBe("martes 1 de diciembre");
    expect(formatEmailDayShort("2026-12-01", "es")).toBe("mar 1 dic");
    expect(formatEmailDay("2026-02-30", "es")).toBe("2026-02-30");
    expect(formatEmailDate("not a date", "es")).toBe("not a date");
    expect(formatEmailDate("2026-13-45", "es")).toBe("2026-13-45");
    expect(() => formatEmailDate("2026-11-20", "!!bad!!")).not.toThrow();
  });
});

describe("html", () => {
  const c = { date: "2026-12-24", time: "21:00", partySize: 4, service: "", venue: { name: "Casa", accent: DEFAULT_ACCENT } };

  it("carries the catalog heading and footer, and lang is the resolved locale", () => {
    for (const locale of shipped) {
      for (const kind of ["confirmation", "cancellation", "notice"] as const) {
        const { html } = buildEmail(kind, c, locale);
        expect(html).toContain(`<html lang="${locale}"`);
        expect(html).toContain(message(locale, `${kind}.heading`));
        expect(html).toContain(message(locale, "footer"));
      }
      const link = buildLinkEmail([{ date: "2026-12-24", time: "21:00", partySize: 2, url: "https://x.test/r#t" }], locale, "Casa");
      expect(link.html).toContain(`<html lang="${locale}"`);
      expect(link.html).toContain(message(locale, "link.button"));
    }
  });

  it("falls back to es markup for a locale without a catalog", () => {
    expect(buildEmail("confirmation", c, unshipped).html).toBe(buildEmail("confirmation", c, "es").html);
  });
});

describe("message", () => {
  it("fills slots and leaves unknown ones as written", () => {
    expect(message("es", "confirmation.preheader", { day: "D", time: "T", party: "P" })).toBe("D a las T, P. Te esperamos.");
    expect(message("es", "confirmation.preheader", { day: "D" })).toContain("{time}");
  });

  it("does not read a value as a slot", () => {
    expect(message("es", "confirmation.lead", { venue: "{party}", party: "4 personas" })).toBe(
      "Tienes mesa en {party} para 4 personas. Te esperamos.",
    );
  });
});
