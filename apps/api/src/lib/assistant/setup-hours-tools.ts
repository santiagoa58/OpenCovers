import { tool } from "ai";
import { z } from "zod";
import type { SetupEnv } from "./setup-env";
import { alreadyRemoved, changeOf, hoursView, rowsOf, same } from "./setup-helpers";
import { fail, segment } from "./tool-support";
import { clock, hoursName, weekdays } from "./setup-schemas";
import { list, record } from "./views";

export function saveOpeningHoursTool({ api }: SetupEnv) {
  return tool({
    description:
      "Add opening hours or change existing ones, found by their name. Send only what changes; new hours need both times, and open every day unless weekdays are given. A name cannot be changed: that is new hours and removing the old ones. Reservations already made stay as they are: find those the change leaves outside the hours and offer to deal with them. The person approves it in the app before it is applied.",
    inputSchema: z.object({
      name: hoursName,
      openStart: clock.optional().describe("Opening time, 24-hour HH:MM"),
      openEnd: clock.optional().describe("Closing time, 24-hour HH:MM. Earlier than the opening time when it closes after midnight"),
      days: weekdays.optional(),
      minPartySize: z.number().int().min(1).nullable().optional().describe("Smallest party. null is no limit"),
      maxPartySize: z.number().int().min(1).nullable().optional().describe("Largest party. null is no limit"),
    }),
    execute: async (input, { toolCallId }) => {
      const all = await rowsOf(api, "/services", "services");
      if ("code" in all) return fail(all.code);
      const current = all.find((row) => same(String(row.name), input.name));
      const openStart = input.openStart ?? current?.openStart;
      const openEnd = input.openEnd ?? current?.openEnd;
      if (!openStart || !openEnd) return fail("opening_hours_need_both_times");
      const answer = await api.post("/services", toolCallId, {
        ...input,
        name: current?.name ?? input.name,
        openStart,
        openEnd,
      });
      if (!answer.ok) return fail(answer.code);
      const saved = list(record(answer.data).services).find((row) => record(row).name === (current?.name ?? input.name));
      return changeOf(current ? hoursView(current) : null, hoursView(saved));
    },
  });
}

export function removeOpeningHoursTool({ api, today }: SetupEnv) {
  return tool({
    description:
      "Remove opening hours, by name. Nothing new can be booked in them; reservations already made stay, and the answer says how many are still to come. The person approves it in the app before it is applied.",
    inputSchema: z.object({ name: hoursName }),
    execute: async ({ name }, { toolCallId }) => {
      const all = await rowsOf(api, "/services", "services");
      if ("code" in all) return fail(all.code);
      const current = all.find((row) => same(String(row.name), name));
      if (!current) return alreadyRemoved;
      const answer = await api.delete(`/services/${segment(String(current.name))}`, toolCallId);
      if (!answer.ok) return fail(answer.code);
      const later = await api.get("/reservations/search", {
        dateStart: today,
        dateEnd: "9999-12-31",
        status: "booked",
      });
      const left = later.ok ? list(record(later.data).reservations).filter((row) => record(row).service === current.name).length : undefined;
      return {
        ok: true as const,
        before: hoursView(current),
        reservationsStillBooked: left,
      };
    },
  });
}
