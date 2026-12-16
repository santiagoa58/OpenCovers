import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { accountRoutes } from "./http/account-routes";
import { availabilityRoutes } from "./http/availability-routes";
import { blocklistRoutes } from "./http/blocklist-routes";
import { dayRoutes } from "./http/day-routes";
import { guestRoutes } from "./http/guest-routes";
import { instanceKeyRoutes } from "./http/instance-key-routes";
import { invitationRoutes } from "./http/invitation-routes";
import { layoutRoutes } from "./http/layout-routes";
import { memberRoutes } from "./http/member-routes";
import { publicBookingRoutes } from "./http/public-booking-routes";
import { publicProfileRoutes } from "./http/public-profile-routes";
import { registerAssistantRoutes } from "./http/assistant-routes";
import { reservationRoutes } from "./http/reservation-routes";
import { roomRoutes } from "./http/room-routes";
import { seatingPlanRoutes } from "./http/seating-plan-routes";
import { sendError } from "./http/send-error";
import { venueAuth } from "./http/staff-auth";
import type { AppEnv } from "./http/types";
import { venueKeyRoutes } from "./http/venue-key-routes";
import { venueSettingsRoutes } from "./http/venue-settings-routes";
import { waitlistRoutes } from "./http/waitlist-routes";
import { widgetRoutes } from "./http/widget-routes";
import { auth, mcpRemote, trustedOrigins } from "./lib/auth";
import { createRateLimiter, rateLimitConfigFromEnv } from "./lib/rate-limit";
import { staffOriginGuard } from "./lib/staff-origin";

const app = new Hono<AppEnv>();

// Above the limiter, so its 429 is not cached either (ADR-0017).
app.use("/v1/public/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

app.use("*", createRateLimiter(rateLimitConfigFromEnv()).middleware);

// Below the limiter, so an oversized body still spends the caller's budget. The widget's largest body is about
// 2 KB and the staff app's (a config with 366 blocked date ranges) about 20 KB.
const bodyTooLarge = (c: Context<AppEnv>) => sendError(c, "invalid_request");
app.use("/v1/public/*", bodyLimit({ maxSize: 16 * 1024, onError: bodyTooLarge }));
const generalBodyLimit = bodyLimit({ maxSize: 256 * 1024, onError: bodyTooLarge });
// The two assistant routes that take files have a larger limit of their own, set below their authentication.
app.use("*", (c, next) => c.req.method === "POST" && /^\/v1\/venues\/[^/]+\/assistant\/(chat|guest-list)$/.test(c.req.path) ? next() : generalBodyLimit(c, next));
app.use("/v1/*", staffOriginGuard(trustedOrigins));

app.get("/health", (c) => c.json({ ok: true, service: "opencovers" }));

app.all("/api/auth/*", (c) => auth.handler(c.req.raw));

if (mcpRemote) {
  // RFC 8414 places the metadata of the issuer <origin>/api/auth at this path.
  const authServerMetadata = oauthProviderAuthServerMetadata(auth);
  app.get("/.well-known/oauth-authorization-server/api/auth", (c) => authServerMetadata(c.req.raw));
}

app.onError((err, c) => {
  console.error(err);
  return c.text("Internal Server Error", 500);
});

// The routes that need no venue login come first: the public venue profile, the guest channel and the widget page.
// Several of them share a prefix with a later route, so the order of these calls is the order of the routes.
app.route("/", publicProfileRoutes);
app.route("/", publicBookingRoutes);
app.route("/", widgetRoutes);

app.use("/v1/venues/:venueId/*", venueAuth);

app.route("/", accountRoutes);
app.route("/", memberRoutes);
app.route("/", blocklistRoutes);
app.route("/", invitationRoutes);
app.route("/", instanceKeyRoutes);
app.route("/", reservationRoutes);
app.route("/", waitlistRoutes);
app.route("/", seatingPlanRoutes);
app.route("/", dayRoutes);
app.route("/", availabilityRoutes);
app.route("/", roomRoutes);
app.route("/", layoutRoutes);
registerAssistantRoutes(app);
app.route("/", venueKeyRoutes);
app.route("/", guestRoutes);
app.route("/", venueSettingsRoutes);

export default app;
