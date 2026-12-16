import { describe, expect, it } from "vitest";
import { LOCALES } from "../src/lib/online-booking.js";
import { notFoundHtml, WAITLIST_TITLES } from "../src/lib/widget-page.js";

describe("the widget not-found page", () => {
  it("is styled, titled, tells the guest what to do, and reads Spanish plus English by default", () => {
    const html = notFoundHtml();
    expect(html).toContain("<style>");
    expect(html).toContain('<html lang="es">');
    expect(html).toContain("<h1>Esta página de reservas no existe</h1>");
    expect(html).toMatch(/llámalo directamente/);
    expect(html).toContain('lang="en"');
  });

  it("follows ?lang= first and Accept-Language second, for every widget locale", () => {
    expect(notFoundHtml("fr")).toContain('<html lang="fr">');
    expect(notFoundHtml("zz", "de-DE,de;q=0.9")).toContain('<html lang="de">');
    expect(notFoundHtml(undefined, "pt-PT")).toContain('<html lang="pt">');
    expect(notFoundHtml("en")).not.toContain('class="en"');
  });

  it("has its own text in every language the booking page speaks, and the same two sentences in each", () => {
    const pages = LOCALES.map((locale) => notFoundHtml(locale));
    for (const [index, locale] of LOCALES.entries()) {
      expect(pages[index]).toContain(`<html lang="${locale}">`);
      // One sentence that it may no longer be active, one that says what to do.
      const body = /<p>([^<]+)<\/p>/.exec(pages[index])?.[1] ?? "";
      expect(body.match(/\.(\s|$)/g), locale).toHaveLength(2);
    }
    expect(new Set(pages).size).toBe(LOCALES.length);
    expect(notFoundHtml("fr")).toContain("<h1>Cette page de réservation n&#39;existe pas</h1>");
    expect(notFoundHtml("de")).toContain("<h1>Diese Reservierungsseite gibt es nicht</h1>");
    expect(Object.keys(WAITLIST_TITLES).sort()).toEqual([...LOCALES].sort());
  });

  it("never reflects the input", () => {
    expect(notFoundHtml("<script>", "<script>")).not.toContain("<script>");
  });
});
