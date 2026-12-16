// The quality bar for every email the engine sends, enforced so nobody has to review each one by eye. It renders every
// kind in every shipped locale, with a full venue, a bare one, no venue and a hostile one, and checks the facts, the
// markup rules, the colors, the size and the calendar file. A new locale or a new kind lands in these loops on its own.
import { describe, expect, it } from "vitest";
import { accentFor, BODY_PX, DARK, DEFAULT_ACCENT, LIGHT, SITE_URL } from "../src/lib/email-layout";
import { EMAIL_CATALOGS, formatEmailDay, message, partyLabel } from "../src/lib/email-messages";
import { emailVenue, type EmailVenue } from "../src/lib/email-venue";
import { buildEmail, buildLinkEmail, buildWaitlistJoinEmail, GUEST_MANAGE_LINK_ENABLED, MAX_SUBJECT_LENGTH, type BuiltEmail } from "../src/lib/mailer";
import { contrast } from "../src/lib/contrast";
import { icsUid } from "../src/lib/ics";
import { parseIcs } from "./ics-parse";
import { must } from "./must";

const MAX_HTML_BYTES = 90 * 1024; // Gmail clips a message at about 102 KB.
const EVIL = `Casa <img src=x onerror=alert(1)> "&' <script>alert(1)</script>`;

const full: EmailVenue = emailVenue(
  { name: "Casa Paco", publicStreet: "Calle Mayor 12", publicLocality: "Madrid", publicPostalCode: "28013", publicPhone: "+34 910 000 000" },
  { logoUrl: "https://cdn.example.com/logo.png", colors: { primary: "#7a1f3d", onPrimary: "#ffffff" } },
);
const bare: EmailVenue = emailVenue({ name: "Casa Paco", publicStreet: null, publicLocality: null, publicPostalCode: null, publicPhone: null });
const hostile: EmailVenue = emailVenue({
  name: EVIL,
  publicStreet: `Calle <b>1</b> "x"`,
  publicLocality: "Madrid & co",
  publicPostalCode: null,
  publicPhone: "+34 910 000 000",
});
const longName: EmailVenue = emailVenue({ name: "Restaurante Casa de Comidas El Rincón de la Abuela Paca y Familia", publicStreet: null, publicLocality: null, publicPostalCode: null, publicPhone: null });
const venues: [string, EmailVenue | undefined][] = [
  ["full", full],
  ["bare", bare],
  ["none", undefined],
  ["hostile", hostile],
  ["long name", longName],
];

const booking = (version: number) => ({
  uid: icsUid("v1", "r1"),
  version,
  startsAt: new Date("2026-12-01T19:30:00Z"),
  endsAt: new Date("2026-12-01T21:30:00Z"),
});
const HOSTILE_NAME = "Mallory <b>x</b> https://evil.example/x\nBcc: a@b.c\r\nSubject: hi";
const base = { date: "2026-12-01", time: "20:30", partySize: 4, service: "Cena", guestName: HOSTILE_NAME, now: new Date("2026-11-20T10:00:00Z") };

interface Case {
  name: string;
  /** The mail kind, the same in every locale and for every venue. */
  kind: string;
  locale: string;
  /** The venue the mail was built for, and the name it has in the list above. */
  venue: EmailVenue | undefined;
  venueName: string;
  mail: BuiltEmail;
  /** The booking facts the text must carry. */
  facts: string[];
  /** Whether the mail is a booking mail with a calendar entry. */
  calendar: "PUBLISH" | "CANCEL" | null;
}

function cases(): Case[] {
  const out: Case[] = [];
  for (const locale of Object.keys(EMAIL_CATALOGS)) {
    const facts = [formatEmailDay(base.date, locale), base.time, String(base.partySize)];
    const add = (kind: string, venueName: string, venue: EmailVenue | undefined, mail: BuiltEmail, calendar: Case["calendar"]) =>
      out.push({ name: `${locale} ${kind} ${venueName}`, kind, locale, venue, venueName, mail, facts, calendar });
    for (const [vname, venue] of venues) {
      const ctx = { ...base, venue };
      add("confirmation", vname, venue, buildEmail("confirmation", { ...ctx, booking: booking(1) }, locale), "PUBLISH");
      add("modification", vname, venue, buildEmail("confirmation", { ...ctx, booking: booking(2) }, locale), "PUBLISH");
      add("cancellation", vname, venue, buildEmail("cancellation", { ...ctx, booking: booking(3) }, locale), "CANCEL");
      add("notice", vname, venue, buildEmail("notice", { ...ctx, booking: booking(1) }, locale), null);
      add(
        "self-service link",
        vname,
        venue,
        buildLinkEmail(
          [
            { date: base.date, time: base.time, partySize: base.partySize, url: "https://reservas.example.com/r?lang=es#tokenA" },
            { date: "2026-12-05", time: "21:00", partySize: 1, url: "https://reservas.example.com/r?lang=es#tokenB" },
          ],
          locale,
          venue,
        ),
        null,
      );
      // The waitlist join (ADR-0021, C70): the date and the party; no time, only the window the guest gave.
      add(
        "waitlist join",
        vname,
        venue,
        buildWaitlistJoinEmail(
          { date: base.date, window: { from: base.time, to: "22:00" }, partySize: base.partySize, url: "https://reservas.example.com/r/waitlist?lang=es#tokenW" },
          locale,
          venue,
        ),
        null,
      );
    }
    // A booking with no calendar data still builds.
    out.push({ name: `${locale} confirmation without booking`, kind: "confirmation without booking", locale, venue: full, venueName: "full", mail: buildEmail("confirmation", { ...base, venue: full }, locale), facts, calendar: null });
  }
  return out;
}

const all = cases();
/**
 * One mail of each kind, for what the layout fixes whatever the language or the venue: the one template writes the
 * media query, the resets, the head metas, the preheader's hiding and padding and the button's height, and no locale
 * or venue datum reaches any of them (the copy and the venue name only fill the text slots, escaped). The Spanish mail
 * with the full venue carries the most blocks, so it has every button a kind can have.
 */
const perKind = all.filter((c) => c.locale === "es" && c.venueName === "full");
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

/** A small tag reader for the layout's own markup (no parser dependency): every start tag with its attributes. */
/** Every link of the html is in the text, except the VML twin and the phone. */
function expectLinksPrinted(mail: { html: string; text: string }, locale: Parameters<typeof message>[0], name: string) {
  for (const href of new Set(hrefs(mail.html))) {
    if (href.startsWith("tel:") || href === SITE_URL) continue;
    // A map link on the address row shows as the address in text. Only the "how to get there" button prints its URL.
    const printed = href.includes("google.com/maps") ? mail.html.includes(`>${message(locale, "map.open")}</a>`) : true;
    if (printed) expect(mail.text, `${name}: ${href}`).toContain(href);
  }
}

/** The calendar sequence of a mail: a change counts up from the first one. */
function sequenceOf(name: string): number {
  if (name.includes("cancellation")) return 3;
  return name.includes("modification") ? 2 : 1;
}

function startTags(html: string): { name: string; attrs: Record<string, string>; end: number }[] {
  const out: { name: string; attrs: Record<string, string>; end: number }[] = [];
  const blank = (m: string) => " ".repeat(m.length);
  const bare = html.replace(/<!--[\s\S]*?-->/g, blank).replace(/<style>[\s\S]*?<\/style>/, blank);
  for (const m of bare.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
    const attrs: Record<string, string> = {};
    for (const at of m[2].matchAll(/([a-z][a-z0-9:-]*)(?:="([^"]*)")?/gi)) attrs[at[1].toLowerCase()] = at[2] ?? "";
    out.push({ name: m[1].toLowerCase(), attrs, end: must(m.index) + m[0].length });
  }
  return out;
}
const cssProps = (style: string): Record<string, string> =>
  Object.fromEntries(style.split(";").filter(Boolean).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]));
const hasClass = (t: { attrs: Record<string, string> }, cls: string) => (t.attrs.class ?? "").split(" ").includes(cls);
const styleBlock = (html: string) => must(/<style>([\s\S]*?)<\/style>/.exec(html))[1];

/**
 * Runs `check` on every case and fails once with every case that broke, each on a line that starts with its name, so
 * one run shows all the broken emails and not only the first.
 */
function everyCase(list: readonly Case[], check: (c: Case) => void) {
  const broken: string[] = [];
  for (const c of list) {
    try {
      check(c);
    } catch (error) {
      const first = (error instanceof Error ? error.message : String(error)).split("\n")[0];
      broken.push(first.startsWith(c.name) ? first.slice(0, 300) : `${c.name}: ${first.slice(0, 300)}`);
    }
  }
  expect(broken).toEqual([]);
}

describe("email quality bar", () => {
  it("covers every kind in every shipped locale", () => {
    expect(all.length).toBeGreaterThan(20);
    for (const locale of Object.keys(EMAIL_CATALOGS)) expect(all.some((c) => c.locale === locale && c.name.includes("cancellation"))).toBe(true);
  });

  it("has one mail of each kind to check what the layout fixes", () => {
    expect(new Set(perKind.map((c) => c.kind)).size).toBe(new Set(all.map((c) => c.kind)).size);
  });

  it("shows no raw ISO date anywhere", () => {
    everyCase(all, ({ mail, name }) => {
      const iso = /\b\d{4}-\d{2}-\d{2}\b/;
      expect(mail.subject, name).not.toMatch(iso);
      expect(mail.text, name).not.toMatch(iso);
      expect(mail.html.replace(/href="[^"]*"/g, ""), name).not.toMatch(iso);
    });
  });

  it("has a bounded, specific subject", () => {
    everyCase(all, ({ mail, name }) => {
      expect(mail.subject.length, name).toBeGreaterThan(10);
      expect(mail.subject.length, name).toBeLessThanOrEqual(MAX_SUBJECT_LENGTH);
      expect(mail.subject, name).not.toMatch(/[—\n\r]/);
    });
  });

  it("escapes every value: no markup from venue data survives", () => {
    everyCase(all, ({ mail, name }) => {
      expect(mail.html, name).not.toMatch(/<script/i);
      expect(mail.html, name).not.toContain("<img src=x");
      expect(mail.html, name).not.toContain("<b>1</b>");
      expect(mail.html, name).not.toMatch(/<[^>]*\sonerror=/i);
    });
  });

  it("has only https links, or tel: for the phone, none empty", () => {
    everyCase(all, ({ mail, name }) => {
      const found = hrefs(mail.html);
      expect(found.length, name).toBeGreaterThan(0);
      for (const href of found) {
        expect(href, `${name}: empty href`).not.toBe("");
        expect(href, `${name}: ${href}`).toMatch(/^(https:\/\/\S+|tel:\+?\d{5,20})$/);
      }
      for (const m of mail.text.matchAll(/https?:\/\/\S+/g)) expect(m[0], name).toMatch(/^https:/);
    });
  });

  it("gives every image fixed size and an alt, so blocked images shift nothing", () => {
    everyCase(all, ({ mail, name }) => {
      for (const img of mail.html.matchAll(/<img\b[^>]*>/g)) {
        expect(img[0], name).toMatch(/\salt="[^"]*"/);
        expect(img[0], name).toMatch(/\swidth="\d+"/);
        expect(img[0], name).toMatch(/\sheight="\d+"/);
      }
    });
  });

  it("has a hidden preheader that is not the heading", () => {
    everyCase(all, ({ mail, name }) => {
      const pre = /<div style="display:none;[^"]*">([^<]*)<\/div>/.exec(mail.html)?.[1] ?? "";
      const visible = pre.replace(/&#8199;|&zwnj;/g, "").trim();
      expect(visible.length, name).toBeGreaterThan(15);
      expect(visible.length, name).toBeLessThanOrEqual(110);
      expect(visible, name).not.toBe(mail.subject);
    });
  });

  it("hides the preheader and pads it so the inbox preview ends at its text", () => {
    everyCase(perKind, ({ mail, name }) => {
      const first = must(startTags(mail.html).find((t) => t.name === "div"));
      expect(cssProps(first.attrs.style ?? ""), name).toMatchObject({
        display: "none",
        "max-height": "0",
        overflow: "hidden",
        "mso-hide": "all",
        opacity: "0",
        "font-size": "0",
        "line-height": "0",
      });
      const inner = mail.html.slice(first.end, mail.html.indexOf("</div>", first.end));
      const padding = /(?:&#8199;|&zwnj;|&nbsp;|&#847;)+$/.exec(inner)?.[0] ?? "";
      const count = (padding.match(/&[#a-z0-9]+;/g) ?? []).length;
      expect(count, name).toBeGreaterThanOrEqual(100);
      expect(count, name).toBeLessThanOrEqual(150);
    });
  });

  it("keeps the preheader padding out of the plain-text part", () => {
    everyCase(all, ({ mail, name }) => {
      expect(mail.text, name).not.toMatch(/&#8199;|&zwnj;|&nbsp;|&#847;/);
      expect(mail.text, name).not.toMatch(/(?:[​-‍  ﻿]|͏)/u);
    });
  });

  it("has a 620px phone breakpoint that fills the width, drops the radius and keeps buttons full width and tall", () => {
    everyCase(perKind, ({ mail, name }) => {
      const media = /@media only screen and \(max-width:\s*620px\)\{([\s\S]*?)\n\}/.exec(styleBlock(mail.html))?.[1] ?? "";
      expect(media, name).not.toBe("");
      const rule = (sel: string) => new RegExp(`(?:^|\\n)\\.${sel}\\{([^}]*)\\}`).exec(media)?.[1] ?? "";
      expect(rule("card"), name).toMatch(/width:100%!important/);
      expect(rule("card"), name).toMatch(/border-radius:0!important/);
      expect(rule("wrap"), name).toMatch(/padding:\d+px 0!important/);
      expect(rule("h1"), name).toMatch(/font-size:2[0-6]px!important/);
      expect(rule("btn-tbl"), name).toMatch(/width:100%!important/);
      expect(rule("btn-a"), name).toMatch(/min-height:(4[4-9]|[5-9]\d)px!important/);
      // The classes sit on the elements, and the inline base stays the 600px layout for clients that drop the block.
      const tags = startTags(mail.html);
      const card = must(tags.find((t) => hasClass(t, "card")));
      expect(card.attrs.width, name).toBe("600");
      expect(cssProps(must(card.attrs.style))["max-width"], name).toBe("600px");
      for (const cls of ["wrap", "h1", "bar"]) expect(tags.some((t) => hasClass(t, cls)), `${name}: ${cls}`).toBe(true);
    });
  });

  it("carries the client resets: Outlook table spacing, image defaults, text size adjust, DPI and a 600px ghost table", () => {
    everyCase(perKind, ({ mail, name }) => {
      const css = styleBlock(mail.html);
      expect(css, name).toMatch(/table,td\{[^}]*border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt/);
      expect(css, name).toMatch(/body\{[^}]*-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%/);
      expect(css, name).toMatch(/img\{-ms-interpolation-mode:bicubic;border:0;outline:none;text-decoration:none;display:block\}/);
      expect(css, name).toMatch(/a\[x-apple-data-detectors\][^{]*\{[^}]*color:inherit!important/);
      expect(mail.html, name).toMatch(/<!--\[if mso\]>(?:(?!<!\[endif\]).)*<o:PixelsPerInch>96<\/o:PixelsPerInch>.*?<!\[endif\]-->/s);
      expect(mail.html, name).toMatch(/<!--\[if mso\]><table[^>]*width="600"[^>]*><tr><td width="600"><!\[endif\]-->/);
      expect(mail.html, name).toContain("<!--[if mso]></td></tr></table><![endif]-->");
      expect(mail.html, name).toContain('<meta name="x-apple-disable-message-reformatting">');
      expect(mail.html, name).toMatch(/<meta name="format-detection" content="[^"]*telephone=no/);
    });
  });

  it("declares a color scheme, a dark palette and a viewport", () => {
    everyCase(perKind, ({ mail, name }) => {
      expect(mail.html, name).toContain('<meta name="color-scheme" content="light dark">');
      expect(mail.html, name).toContain("@media (prefers-color-scheme:dark)");
      expect(mail.html, name).toContain('name="viewport"');
    });
  });

  it("declares the language and a title in every mail, as the locale gives them", () => {
    everyCase(all, ({ mail, name, locale }) => {
      expect(mail.html, name).toContain(`<html lang="${locale}"`);
      expect(mail.html, name).toMatch(/<title>[^<]+<\/title>/);
    });
  });

  it("stays under the size budget", () => {
    everyCase(all, ({ mail, name }) => {
      expect(Buffer.byteLength(mail.html), name).toBeLessThan(MAX_HTML_BYTES);
    });
  });

  it("sets text at 16px or more for the body, 13px or more for everything but the preheader", () => {
    expect(BODY_PX).toBeGreaterThanOrEqual(16);
    everyCase(all, ({ mail, name }) => {
      const visible = mail.html.replace(/<div style="display:none;[^"]*">[^<]*<\/div>/, "").replace(/<style>[\s\S]*?<\/style>/, "");
      const sizes = [...visible.matchAll(/font-size:(\d+)px/g)].map((m) => Number(m[1]));
      expect(Math.min(...sizes), name).toBeGreaterThanOrEqual(13);
      expect(visible, name).toContain(`font-size:${BODY_PX}px`);
    });
  });

  it("makes every button at least 44px tall", () => {
    let buttons = 0;
    everyCase(perKind, ({ mail, name }) => {
      for (const a of mail.html.matchAll(/<a class="btn-a[^"]*"[^>]*>/g)) {
        buttons += 1;
        expect(a[0], name).toMatch(/min-height:(4[4-9]|[5-9]\d)px/);
      }
    });
    expect(buttons).toBeGreaterThan(0);
  });

  it("has a plain text part that says the same things", () => {
    everyCase(all, ({ mail, name, facts, venue, locale }) => {
      expect(mail.text.trim().length, name).toBeGreaterThan(40);
      expect(mail.text.endsWith("\n"), name).toBe(true);
      for (const fact of facts) expect(mail.text, `${name}: ${fact}`).toContain(fact);
      // The text names the venue, and every link of the html is in the text, except the VML twin and the phone.
      if (venue?.name && facts.length > 0) expect(mail.text, name).toContain(venue.name);
      expectLinksPrinted(mail, locale, name);
      expect(mail.text, name).not.toMatch(/<(table|td|div|a|span|br|style)\b/i);
    });
  });

  it("carries the facts in the html as well", () => {
    everyCase(all, ({ mail, name, facts }) => {
      for (const fact of facts) expect(mail.html.replace(/&amp;/g, "&"), `${name}: ${fact}`).toContain(fact);
    });
  });

  it("attaches a well-formed calendar file to the booking mails", () => {
    const booked = all.filter((c) => c.calendar);
    expect(booked.length).toBeGreaterThan(0);
    everyCase(booked, ({ mail, name, calendar }) => {
      expect(mail.attachments, name).toHaveLength(1);
      const [maybeFile] = mail.attachments;
      const file = must(maybeFile, "the calendar file");
      expect(file.filename, name).toMatch(/^[a-z-]+\.ics$/);
      const ics = parseIcs(Buffer.from(file.content, "base64").toString("utf8"));
      expect(ics.calendar.find((p) => p.name === "METHOD")?.value, name).toBe(calendar);
      expect(ics.get("DTSTART"), name).toBe("20261201T193000Z");
      expect(ics.get("DTEND"), name).toBe("20261201T213000Z");
      expect(ics.get("UID"), name).toBe(icsUid("v1", "r1"));
      expect(ics.get("STATUS"), name).toBe(calendar === "CANCEL" ? "CANCELLED" : "CONFIRMED");
      expect(Number(ics.get("SEQUENCE")), name).toBe(sequenceOf(name));
      // No venue text is trusted blindly into the file: it is escaped, never a new property.
      expect(ics.event.map((p) => p.name), name).not.toContain("ATTENDEE");
      expect(ics.event.map((p) => p.name), name).not.toContain("ORGANIZER");
    });
  });

  it("attaches nothing to the other mails", () => {
    const plain = all.filter((c) => !c.calendar);
    expect(plain.length).toBeGreaterThan(0);
    everyCase(plain, ({ mail, name }) => {
      expect(mail.attachments ?? [], name).toHaveLength(0);
    });
  });
});

describe("what a mail says about the venue", () => {
  it("uses the address, the phone and a map link only when the venue set them", () => {
    const withData = buildEmail("confirmation", { ...base, venue: full, booking: booking(1) }, "es");
    expect(withData.html).toContain("Calle Mayor 12, 28013 Madrid");
    expect(withData.html).toContain('href="tel:+34910000000"');
    expect(withData.html).toContain("https://www.google.com/maps/search/?api=1&amp;query=");
    const without = buildEmail("confirmation", { ...base, venue: bare, booking: booking(1) }, "es");
    expect(without.html).not.toContain("google.com/maps");
    expect(without.html).not.toContain("tel:");
    expect(without.html).not.toContain("Dónde");
    expect(without.html).not.toContain("Teléfono");
  });

  it("writes the day and the party in the locale, in the venue's own calendar day", () => {
    const mail = buildEmail("confirmation", { ...base, venue: full, booking: booking(1) }, "es");
    expect(mail.text).toContain("martes 1 de diciembre");
    expect(mail.subject).toBe("Reserva confirmada en Casa Paco: mar 1 dic, 20:30");
    expect(partyLabel("es", 1)).toBe("1 persona");
    expect(partyLabel("es", 4)).toBe("4 personas");
  });

  it("cuts a long venue name in the subject and never the day and time", () => {
    const mail = buildEmail("confirmation", { ...base, venue: longName }, "es");
    expect(mail.subject.length).toBeLessThanOrEqual(MAX_SUBJECT_LENGTH);
    expect(mail.subject).toContain("…");
    expect(mail.subject.endsWith("mar 1 dic, 20:30")).toBe(true);
  });

  it("never carries guest-typed text in a mail to the guest or its calendar file", () => {
    const sneaky = { ...base, venue: full, booking: booking(1), guestName: "Mallory", notes: "MalloryNote", commentary: "MalloryComment" };
    for (const [kind, version] of [["confirmation", 1], ["confirmation", 2], ["cancellation", 3]] as const) {
      const { html, text, subject, attachments } = buildEmail(kind, { ...sneaky, booking: booking(version) } as never, "es");
      const ics = attachments.map((a) => Buffer.from(a.content, "base64").toString("utf8")).join("");
      for (const part of [html, text, subject, ics]) expect(part).not.toContain("Mallory");
    }
    const link = buildLinkEmail([{ date: base.date, time: base.time, partySize: 2, url: "https://x.test/r#t" }], "es", full);
    expect(link.html + link.text + link.subject).not.toContain("Mallory");
  });

  it("names the guest in the venue's notice as one safe line of text, never a link", () => {
    const mail = buildEmail("notice", { ...base, venue: full }, "es");
    expect(mail.text).toContain("A nombre de: Mallory <b>x</b> https://evil.example/x Bcc: a@b.c Subject: hi\n");
    expect(mail.text.split("\n").some((l) => /^(Bcc|Subject):/.test(l))).toBe(false);
    expect(mail.html).toContain("Mallory &lt;b&gt;x&lt;/b&gt; https://evil.example/x Bcc: a@b.c Subject: hi");
    expect(mail.html).not.toContain("<b>x</b>");
    expect(mail.html).not.toMatch(/<a [^>]*evil\.example/);
    expect(mail.subject).not.toContain("Mallory");
    const long = buildEmail("notice", { ...base, venue: full, guestName: "ñ".repeat(200) }, "es");
    expect(long.text).toContain(`A nombre de: ${"ñ".repeat(79)}…\n`);
    expect(buildEmail("notice", { ...base, venue: full, guestName: " \n\t " }, "es").html).not.toContain("A nombre de");
  });

  it("leaves the self-service link out of the confirmation while the stage is off", () => {
    expect(GUEST_MANAGE_LINK_ENABLED).toBe(false);
    const withUrl = { ...base, venue: full, booking: booking(1), manageUrl: "https://reservas.example.com/r?lang=es#secret" };
    for (const kind of ["confirmation", "cancellation", "notice"] as const) {
      const mail = buildEmail(kind, withUrl, "es");
      expect(mail.html).not.toContain("secret");
      expect(mail.text).not.toContain("secret");
      expect(mail.html).not.toContain(EMAIL_CATALOGS.es["confirmation.manage"]);
    }
  });

  it("has the manage slot ready: on, the confirmation gets its button, a change does too, a cancel and a notice never", () => {
    const withUrl = { ...base, venue: full, booking: booking(1), manageUrl: "https://reservas.example.com/r?lang=es#secret" };
    const on = buildEmail("confirmation", withUrl, "es", { manageLinkEnabled: true });
    expect(on.html).toContain("Gestionar mi reserva");
    expect(on.text).toContain("Gestionar mi reserva: https://reservas.example.com/r?lang=es#secret");
    expect(buildEmail("confirmation", { ...withUrl, manageUrl: undefined }, "es", { manageLinkEnabled: true }).html).not.toContain("Gestionar");
    expect(buildEmail("cancellation", withUrl, "es", { manageLinkEnabled: true }).html).not.toContain("secret");
    expect(buildEmail("notice", withUrl, "es", { manageLinkEnabled: true }).html).not.toContain("secret");
  });
});

describe("colors", () => {
  const pairs = (p: typeof LIGHT | typeof DARK): [string, string, string][] => [
    ["ink on page", p.ink, p.page],
    ["ink on card", p.ink, p.card],
    ["ink on panel", p.ink, p.panel],
    ["muted on page", p.muted, p.page],
    ["muted on card", p.muted, p.card],
    ["muted on panel", p.muted, p.panel],
    ["link on card", p.link, p.card],
    ["link on panel", p.link, p.panel],
    ["button text on button", p.onAccent, p.accent],
  ];

  it.each([...pairs(LIGHT).map((x) => ["light", ...x] as const), ...pairs(DARK).map((x) => ["dark", ...x] as const)])(
    "%s: %s is at least 4.5:1",
    (_mode, _name, fg, bg) => {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("never uses pure black or white for text, so forced inversion does not flip it hard", () => {
    expect(LIGHT.ink).not.toBe("#000000");
    expect(DARK.ink).not.toBe("#ffffff");
  });

  it("keeps a venue's button colors only when they pass 4.5:1, and falls back to the brand's otherwise", () => {
    const good = accentFor({ primary: "#7a1f3d", onPrimary: "#ffffff" });
    expect(good.accent).toBe("#7a1f3d");
    expect(contrast(good.onAccent, good.accent)).toBeGreaterThanOrEqual(4.5);
    expect(accentFor({ primary: "#ffe066", onPrimary: "#ffffff" })).toEqual(DEFAULT_ACCENT);
    expect(accentFor({ primary: "javascript:alert(1)" })).toEqual(DEFAULT_ACCENT);
    expect(accentFor(undefined)).toEqual(DEFAULT_ACCENT);
    for (const theme of [accentFor({ primary: "#102a43" }), accentFor({ primary: "#d64545", onPrimary: "#000000" }, { primary: "#ffb3b3", onPrimary: "#2b0a0a" })]) {
      expect(contrast(theme.onAccent, theme.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.darkOnAccent, theme.darkAccent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("applies a venue's accent to the button, the VML button and the bar", () => {
    const { html } = buildEmail("confirmation", { ...base, venue: full, booking: booking(1) }, "es");
    expect(html).toContain("background-color:#7a1f3d");
    expect(html).toContain('fillcolor="#7a1f3d"');
    expect(html).toContain("<!--[if mso]><v:roundrect");
  });

  it("uses a venue logo only over https, on its own white tile", () => {
    expect(buildEmail("confirmation", { ...base, venue: full }, "es").html).toContain("https://cdn.example.com/logo.png");
    const insecure = emailVenue({ name: "X", publicStreet: null, publicLocality: null, publicPostalCode: null, publicPhone: null }, { logoUrl: "http://cdn.example.com/logo.png" });
    expect(insecure.logoUrl).toBeUndefined();
  });
});

describe("catalog copy", () => {
  it.each(Object.keys(EMAIL_CATALOGS))("%s has no long dash, no double space and no stray whitespace", (locale) => {
    for (const [id, text] of Object.entries(EMAIL_CATALOGS[locale])) {
      expect(text, id).not.toContain("—");
      expect(text, id).not.toMatch(/ {2}/);
      expect(text, id).toBe(text.trim());
    }
  });

  it.each(Object.keys(EMAIL_CATALOGS))("%s has no exclamation mark, no semicolon and no invisible space", (locale) => {
    for (const [id, text] of Object.entries(EMAIL_CATALOGS[locale])) {
      expect(text, id).not.toMatch(/[!¡;]/);
      // A no-break space would reach the plain-text part, which mail clients show as typed.
      expect(text, id).not.toMatch(/[\u00a0\u2007\u200b-\u200d\u202f\ufeff]/u);
    }
  });

  it.each(Object.keys(EMAIL_CATALOGS))("%s ends with a full stop exactly where es does: sentences do, labels and subjects do not", (locale) => {
    const es = must(EMAIL_CATALOGS.es);
    for (const [id, text] of Object.entries(EMAIL_CATALOGS[locale])) {
      expect(text.endsWith("."), `${id}: ${text}`).toBe(es[id as keyof typeof es].endsWith("."));
    }
  });

  it("writes Spanish with its accents", () => {
    const es = Object.values(must(EMAIL_CATALOGS.es)).join("\n");
    for (const wrong of [/\bDia\b/, /\bAnadir\b/, /\bCancelacion\b/, /pedido tu,/, /\bConfirmacion\b/, /\bTelefono\b/, /\bDonde\b/]) {
      expect(es).not.toMatch(wrong);
    }
  });
});
