// Writes one sample file per email and language (HTML, plain text and the calendar file) to a folder, so the layout
// can be opened in a browser and a native speaker can read each language as a guest gets it. The venue is a made-up
// one with an address and a phone, and "bare" has neither, to see both shapes.
// Run: pnpm --filter @opencovers/api exec tsx scripts/email-samples.ts [outDir]
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EMAIL_CATALOGS } from "../src/lib/email-messages";
import { emailVenue } from "../src/lib/email-venue";
import { buildEmail, buildLinkEmail, buildWaitlistJoinEmail, type BuiltEmail } from "../src/lib/mailer";

const out = resolve(process.argv[2] ?? "email-samples");
mkdirSync(out, { recursive: true });

const venue = emailVenue({
  name: "Casa Paco",
  publicStreet: "Calle Mayor 12",
  publicLocality: "Madrid",
  publicPostalCode: "28013",
  publicPhone: "+34 910 000 000",
});
const bare = emailVenue({ name: "Casa Paco", publicStreet: null, publicLocality: null, publicPostalCode: null, publicPhone: null });
const booking = (version: number) => ({
  uid: "0123456789abcdef0123456789abcdef@opencovers.dev",
  version,
  startsAt: new Date("2026-12-01T19:30:00Z"),
  endsAt: new Date("2026-12-01T21:30:00Z"),
});
const ctx = { date: "2026-12-01", time: "20:30", partySize: 4, service: "Cena", venue, booking: booking(1), now: new Date("2026-11-20T10:00:00Z") };
const mails: Record<string, BuiltEmail> = {};

for (const locale of Object.keys(EMAIL_CATALOGS)) {
  const link = (token: string) => `https://reservas.example.com/r?lang=${locale}#${token}`;
  Object.assign(mails, {
    [`${locale}-confirmation`]: buildEmail("confirmation", ctx, locale),
    [`${locale}-confirmation-bare`]: buildEmail("confirmation", { ...ctx, venue: bare, service: "" }, locale),
    [`${locale}-modification`]: buildEmail("confirmation", { ...ctx, booking: booking(2) }, locale),
    [`${locale}-cancellation`]: buildEmail("cancellation", { ...ctx, booking: booking(3) }, locale),
    [`${locale}-notice`]: buildEmail("notice", { ...ctx, guestName: "Maya Patel" }, locale),
    [`${locale}-self-service-link`]: buildLinkEmail(
      [
        { date: "2026-12-01", time: "20:30", partySize: 4, url: link("tokenA") },
        { date: "2026-12-05", time: "21:00", partySize: 2, url: link("tokenB") },
      ],
      locale,
      venue,
    ),
    [`${locale}-waitlist-join`]: buildWaitlistJoinEmail(
      { date: "2026-12-01", window: { from: "20:30", to: "22:00" }, partySize: 2, url: `https://reservas.example.com/r/waitlist?lang=${locale}#tokenW` },
      locale,
      venue,
    ),
  });
}

for (const [name, mail] of Object.entries(mails)) {
  writeFileSync(join(out, `${name}.html`), mail.html);
  writeFileSync(join(out, `${name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}`);
  const ics = mail.attachments[0];
  if (ics) writeFileSync(join(out, `${name}.ics`), Buffer.from(ics.content, "base64"));
}
console.log(`wrote ${Object.keys(mails).length} emails to ${out}`);
