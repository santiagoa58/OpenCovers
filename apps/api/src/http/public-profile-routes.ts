import { Hono } from "hono";
import { db } from "../db/client";
import { errorBody } from "../lib/errors";
import { etagMatches, etagOf, getJsonLd } from "../lib/public-profile";
import type { AppEnv } from "./types";

export const publicProfileRoutes = new Hono<AppEnv>();

// Public and unauthenticated by design (ADR-0012). It must stay above the
// venue auth middleware below. GET is not rate limited (ADR-0007).
const NOT_FOUND_BODY = JSON.stringify(errorBody("venue_not_found"));

publicProfileRoutes.options("/v1/venues/:venueId/public.jsonld", (c) =>
  c.body(null, 204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Max-Age": "86400",
  }),
);

publicProfileRoutes.get("/v1/venues/:venueId/public.jsonld", async (c) => {
  const doc = await getJsonLd(db, c.req.param("venueId"));
  if (!doc) {
    return c.body(NOT_FOUND_BODY, 404, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=60",
    });
  }
  const body = JSON.stringify(doc);
  const etag = etagOf(body);
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=300",
    ETag: etag,
    Vary: "Accept-Encoding",
  };
  if (etagMatches(c.req.header("if-none-match"), etag)) return c.body(null, 304, headers);
  return c.body(body, 200, { ...headers, "Content-Type": "application/ld+json; charset=utf-8" });
});
