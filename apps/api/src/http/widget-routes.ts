import { Hono, type Context } from "hono";
import { db } from "../db/client";
import { LOCALES } from "../lib/online-booking";
import { resolveBookingKey } from "../lib/public-booking";
import {
  defaultWidgetDist,
  embedScriptHeaders,
  notFoundHtml,
  preferredLanguage,
  readWidgetAsset,
  SELF_SERVICE_TITLES,
  selfServiceHeaders,
  servesWidgetOn,
  WAITLIST_TITLES,
  widgetAssets,
  widgetEmbedScript,
  widgetHeaders,
  widgetHtml,
  widgetServingFromEnv,
} from "../lib/widget-page";
import type { AppEnv } from "./types";

export const widgetRoutes = new Hono<AppEnv>();
const widgetServing = widgetServingFromEnv();

// The widget page (ADR-0017 section 1). The API serves it, not Caddy, because `frame-ancestors` is per venue.
// Not rate limited. An unknown, rotated or disabled key, and a host that is not the widget's, read alike.
const widgetDist = () => process.env.WIDGET_DIST || defaultWidgetDist();
const widgetNotFound = (c: Context<AppEnv>) =>
  c.body(notFoundHtml(c.req.query("lang"), c.req.header("accept-language")), 404, widgetHeaders([]));
const widgetNotBuilt = (c: Context<AppEnv>) => {
  console.error(`widget page: no build in ${widgetDist()}. Run pnpm --filter @opencovers/widget build.`);
  return c.body("The booking widget is not built.", 503, {
    ...widgetHeaders([]),
    "Content-Type": "text/plain; charset=utf-8",
  });
};

const widgetFileNotFound = (c: Context<AppEnv>) =>
  c.body("Not found", 404, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });

// Browsers ask for /favicon.ico on every page. The widget host answers 204 (no icon, no console error) with no
// body, so the page's CSP and the uniform 404 of every other route are untouched. Anywhere else it is a 404.
widgetRoutes.get("/favicon.ico", (c, next) => {
  if (!servesWidgetOn(widgetServing, c.req.url)) return next();
  return c.body(null, 204, { "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
});

widgetRoutes.get("/w/assets/:file", (c) => {
  const asset = servesWidgetOn(widgetServing, c.req.url) && readWidgetAsset(widgetDist(), c.req.param("file"));
  if (!asset) return widgetFileNotFound(c);
  return c.body(new Uint8Array(asset.body), 200, {
    "Content-Type": asset.type,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
});

// The optional resize script (ADR-0017 stage 10). Above `/w/:bookingKey`, which would otherwise take its name.
widgetRoutes.get("/w/embed.js", (c) => {
  const script = servesWidgetOn(widgetServing, c.req.url) && widgetEmbedScript(widgetDist());
  if (!script) return widgetFileNotFound(c);
  const headers = embedScriptHeaders(script.etag);
  const tags = c.req.header("if-none-match")?.split(",") ?? [];
  if (tags.some((tag) => tag.trim().replace(/^W\//, "") === script.etag)) return c.body(null, 304, headers);
  return c.body(new Uint8Array(script.body), 200, headers);
});

widgetRoutes.get("/w/:bookingKey", async (c) => {
  if (!servesWidgetOn(widgetServing, c.req.url)) return widgetNotFound(c);
  const target = await resolveBookingKey(db, c.req.param("bookingKey"));
  if (!target) return widgetNotFound(c);
  const assets = widgetAssets(widgetDist());
  if (!assets) return widgetNotBuilt(c);
  // `?lang=`, then the guest's browser language when the widget speaks it, then the venue's setting.
  const lang = c.req.query("lang");
  const html = widgetHtml({
    lang:
      (lang && (LOCALES as readonly string[]).includes(lang) ? lang : null) ??
      preferredLanguage(c.req.header("accept-language"), LOCALES) ??
      target.settings.locale,
    title: target.venue.name,
    assets,
  });
  return c.body(html, 200, widgetHeaders(target.settings.allowedOrigins));
});

// The self-service page (ADR-0017 section 2, stage 6), the same widget build. The token rides in the fragment and
// never reaches this route, so the page is the same for every booking and reads the booking itself. It answers on
// the hosts `/w/*` answers on, and is never framed.
widgetRoutes.get("/r", (c) => {
  if (!servesWidgetOn(widgetServing, c.req.url)) return widgetNotFound(c);
  const assets = widgetAssets(widgetDist());
  if (!assets) return widgetNotBuilt(c);
  const query = c.req.query("lang");
  const lang =
    (query && Object.hasOwn(SELF_SERVICE_TITLES, query) ? query : null) ??
    preferredLanguage(c.req.header("accept-language"), Object.keys(SELF_SERVICE_TITLES)) ??
    "es";
  return c.body(widgetHtml({ lang, title: SELF_SERVICE_TITLES[lang], assets }), 200, selfServiceHeaders());
});

// The page of a waitlist leave link (ADR-0021, C74), served as `/r` is: the same build and headers, one page for
// every entry. The widget reads the token from the fragment (stage 12).
widgetRoutes.get("/r/waitlist", (c) => {
  if (!servesWidgetOn(widgetServing, c.req.url)) return widgetNotFound(c);
  const assets = widgetAssets(widgetDist());
  if (!assets) return widgetNotBuilt(c);
  const query = c.req.query("lang");
  const lang =
    (query && Object.hasOwn(WAITLIST_TITLES, query) ? query : null) ??
    preferredLanguage(c.req.header("accept-language"), Object.keys(WAITLIST_TITLES)) ??
    "es";
  return c.body(widgetHtml({ lang, title: WAITLIST_TITLES[lang], assets }), 200, selfServiceHeaders());
});
