import { describe, expect, it } from "vitest";
import { embedSnippet, embedTitle, LOCALES, scriptSnippet } from "./online-booking";

describe("the embed code", () => {
  it("has a title of its own for every language the booking page speaks", () => {
    const titles = LOCALES.map(embedTitle);
    for (const title of titles) expect(title.trim()).not.toBe("");
    // The same words the booking script uses for each language, so both snippets name the frame alike.
    expect(new Set(titles).size).toBe(LOCALES.length);
    expect(embedTitle("es")).toBe("Reserva una mesa");
    expect(embedTitle("en")).toBe("Book a table");
    expect(embedTitle("fr")).toBe("Réserver une table");
  });

  it("falls back to English for a language it does not know", () => {
    expect(embedTitle("nl")).toBe("Book a table");
    expect(embedTitle("")).toBe("Book a table");
  });

  it("titles the plain frame in the booking page's language", () => {
    expect(embedSnippet("https://book.example.com/", "pk_abc", false, "de")).toBe(
      '<iframe src="https://book.example.com/w/pk_abc" title="Tisch reservieren" width="100%" height="640" style="border:0" loading="lazy"></iframe>',
    );
  });

  it("tells the script the title only when it is not the script's own English one", () => {
    expect(scriptSnippet("https://book.example.com", "pk_abc", false, "en")).toBe(
      '<script src="https://book.example.com/w/embed.js" data-key="pk_abc" async></script>',
    );
    expect(scriptSnippet("https://book.example.com", "pk_abc", true, "it")).toBe(
      '<script src="https://book.example.com/w/embed.js" data-key="pk_abc" data-title="Prenota un tavolo" data-scheme="auto" async></script>',
    );
  });

  it("writes no title that could break out of its attribute", () => {
    for (const locale of LOCALES) expect(embedTitle(locale)).not.toMatch(/["<>&]/);
  });
});
