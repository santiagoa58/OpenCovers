import { tool } from "ai";
import { z } from "zod";
import type { SetupEnv } from "./setup-env";
import { fieldsOf, pick, updateSettings } from "./setup-helpers";
import { fail } from "./tool-support";
import { AT_LEAST_ONE, bookingRulesSchema, changesSomething, onlineBookingSchema, publicProfileSchema } from "./setup-schemas";

export function getSettingsTool({ api }: SetupEnv) {
  return tool({
    description:
      "The restaurant's settings: closed dates and booking rules, online booking, and the public profile. Use it to answer questions about them, and before changing a setting that replaces a whole list.",
    inputSchema: z.object({}),
    execute: async () => {
      const [config, online, profile] = await Promise.all([api.get("/config"), api.get("/online-booking"), api.get("/public-profile")]);
      for (const answer of [config, online, profile]) if (!answer.ok) return fail(answer.code);
      return {
        ok: true as const,
        bookingRules: config.ok ? pick(config.data, fieldsOf(bookingRulesSchema)) : {},
        onlineBooking: online.ok ? pick(online.data, fieldsOf(onlineBookingSchema)) : {},
        publicProfile: profile.ok ? pick(profile.data, fieldsOf(publicProfileSchema)) : {},
      };
    },
  });
}

export function updateBookingRulesTool({ api }: SetupEnv) {
  return tool({
    description:
      "Change closed dates or booking rules. Send only the settings that change. They apply to new reservations: find the reservations already made that the change concerns, such as those on a newly closed date, and offer to deal with them. The person approves it in the app before it is applied.",
    inputSchema: bookingRulesSchema.refine(changesSomething, AT_LEAST_ONE),
    execute: async (input, { toolCallId }) => updateSettings(api, "/config", toolCallId, input),
  });
}

export function updateOnlineBookingTool({ api }: SetupEnv) {
  return tool({
    description:
      "Change what guests can do on the online booking page, or turn it on or off. Send only the settings that change. The person approves it in the app before it is applied.",
    inputSchema: onlineBookingSchema.refine(changesSomething, AT_LEAST_ONE),
    execute: async (input, { toolCallId }) => updateSettings(api, "/online-booking", toolCallId, input),
  });
}

export function updatePublicProfileTool({ api }: SetupEnv) {
  return tool({
    description:
      "Change the restaurant's public profile for search engines: address, public phone, links, cuisine and price range. Send only what changes; null clears a detail. The person approves it in the app before it is applied.",
    inputSchema: publicProfileSchema.refine(changesSomething, AT_LEAST_ONE),
    execute: async (input, { toolCallId }) => updateSettings(api, "/public-profile", toolCallId, input),
  });
}
