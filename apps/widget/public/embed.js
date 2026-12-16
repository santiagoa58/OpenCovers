/*
 * OpenCovers booking widget embed (ADR-0017 section 1, stage 10).
 *   <script src="https://book.example.com/w/embed.js" data-key="pk_..." async></script>
 * Optional: data-scheme="auto" lets the widget follow the visitor's light or dark setting (it stays light otherwise).
 * Optional: data-lang="en" (one of the supported language codes below) forces the widget's language.
 * Optional: data-title="..." names the iframe for screen readers (otherwise "Book a table" in the widget's language).
 * Puts the widget's iframe right after this tag and sets its height from the widget's height messages. It reads
 * one thing from the page: the `lang` of the <html> element, reduced to one of the fixed codes below (or dropped).
 * Nothing but a height crosses postMessage.
 */
// A block, not a function, keeps the names off the page; `const` and arrow functions stay inside it.
{
  const MESSAGE = "opencovers:height";
  const MIN_HEIGHT = 100;
  const MAX_HEIGHT = 6000;

  // Keep in sync with LOCALES in apps/api/src/lib/online-booking.ts and CATALOGS in apps/widget/src/messages.ts
  // (apps/api/test/locales.test.ts compares them).
  const LANGS = ["es", "en", "ca", "fr", "de", "it", "pt"];

  // The iframe's name, which a screen reader announces, in the language the widget is asked for. Escapes keep
  // this file plain ASCII, so it reads the same whatever charset the host page assumes.
  const TITLES = {
    es: "Reserva una mesa",
    en: "Book a table",
    ca: "Reserva una taula",
    fr: "R\u00e9server une table",
    de: "Tisch reservieren",
    it: "Prenota un tavolo",
    pt: "Reservar uma mesa",
  };

  // The base subtag (before the first - or _), lower case, as the matching fixed code or "".
  const pickLang = (value) => {
    if (typeof value !== "string") return "";
    const base = value.split(/[-_]/)[0].toLowerCase();
    return LANGS.find((code) => code === base) ?? "";
  };

  const pageLang = () => {
    const root = document.documentElement;
    return root ? root.lang : "";
  };

  // The widget's address, with only values this script fixes itself in the query.
  const widgetSrc = (script, origin, key) => {
    const query = [];
    // Only the one value `auto` means anything, and it is sent as a fixed string, never the attribute's own text.
    if (script.getAttribute("data-scheme") === "auto") query.push("scheme=auto");
    // Language: data-lang, else the page's <html lang>, else none (the venue's locale applies). What goes into the
    // URL is the entry of LANGS that matches, never the attribute or page text itself.
    const lang = pickLang(script.getAttribute("data-lang")) || pickLang(pageLang());
    if (lang) query.push(`lang=${lang}`);
    return { lang, src: `${origin}/w/${key}${query.length ? `?${query.join("&")}` : ""}` };
  };

  const createFrame = (script, origin, key) => {
    const iframe = document.createElement("iframe");
    const { lang, src } = widgetSrc(script, origin, key);
    iframe.src = src;
    // Without a language the widget speaks the restaurant's own, which this script cannot know: English then.
    iframe.title = script.getAttribute("data-title") || TITLES[lang] || TITLES.en;
    iframe.setAttribute("loading", "lazy");
    iframe.style.display = "block";
    iframe.style.width = "100%";
    iframe.style.height = "640px";
    iframe.style.border = "0";
    return iframe;
  };

  const heightOf = (data) => {
    if (!data || typeof data !== "object") return null;
    const keys = Object.keys(data).sort();
    if (keys.length !== 2 || keys[0] !== "height" || keys[1] !== "type") return null;
    if (data.type !== MESSAGE || typeof data.height !== "number" || !Number.isFinite(data.height) || data.height < 0) {
      return null;
    }
    return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(data.height)));
  };

  const followHeight = (iframe, origin) => {
    window.addEventListener("message", (event) => {
      const frame = iframe.contentWindow;
      if (event.origin !== origin || !frame || event.source !== frame) return;
      const height = heightOf(event.data);
      if (height !== null) iframe.style.height = `${height}px`;
    });
  };

  // Adds the widget after this script tag, once, when the tag carries a booking key.
  const embed = (script) => {
    script.setAttribute("data-opencovers-embedded", "");
    const key = script.getAttribute("data-key") || "";
    if (!/^pk_[A-Za-z0-9_-]{16,64}$/.test(key)) {
      console.warn("OpenCovers: data-key must be the venue's booking key (pk_...). No widget added.");
      return;
    }
    // The widget lives where this script came from, never where the page says.
    const origin = new URL(script.src).origin;
    const iframe = createFrame(script, origin, key);
    script.parentNode.insertBefore(iframe, script.nextSibling);
    followHeight(iframe, origin);
  };

  const script = document.currentScript;
  if (script && !script.hasAttribute("data-opencovers-embedded")) embed(script);
}
