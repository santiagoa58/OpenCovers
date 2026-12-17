import { tool } from "ai";
import { z } from "zod";
import { fail, segment } from "./tool-support";
import type { ToolEnv } from "./tool-env";
import { date, guestName, id, partySize } from "./tool-inputs";
import { list, record, waitlistView } from "./views";

export function addToWaitlistTool({ api }: ToolEnv) {
  return tool({
    description:
      "Add a party to today's waitlist when no table is free. The person approves it in the app before it is applied.",
    inputSchema: z.object({ partySize, guestName: guestName.optional() }),
    execute: async (input, { toolCallId }) => {
      // The API answers with the whole queue. The ids that already waited tell which entry is the new one, and
      // the app needs that id to take the party off again when the person presses Undo.
      const before = await api.get("/waitlist");
      const known = new Set(before.ok ? list(record(before.data).entries).map((row) => String(record(row).id ?? "")) : []);
      const answer = await api.post("/waitlist", toolCallId, {
        partySize: input.partySize,
        guest: input.guestName ? { name: input.guestName } : undefined,
      });
      if (!answer.ok) return fail(answer.code);
      const entries = list(record(answer.data).entries).map(waitlistView);
      const alike = (row: (typeof entries)[number]) => row.partySize === input.partySize && (row.guestName ?? "") === (input.guestName ?? "");
      const unseen = entries.filter((row) => !known.has(row.id));
      // A repeat of the same call adds nothing, so nothing is new: then it is the newest party that looks like it.
      const [entry] = (unseen.some(alike) ? unseen.filter(alike) : entries.filter(alike)).sort((a, b) =>
        b.waitingSince.localeCompare(a.waitingSince),
      );
      return { ok: true as const, waiting: entries.length, entry, entries };
    },
  });
}

export function seatFromWaitlistTool({ api, reservationAnswer }: ToolEnv) {
  return tool({
    description:
      "Seat a waiting party now: the engine picks a table and the entry leaves the waitlist. The person approves it in the app before it is applied, and can undo it there: the party then waits again in the place it had.",
    inputSchema: z.object({ entryId: id.describe("Waitlist entry id, taken from listWaitlist") }),
    execute: async (input, { toolCallId }) =>
      reservationAnswer(await api.post(`/waitlist/${segment(input.entryId)}/seat`, toolCallId)),
  });
}

export function removeFromWaitlistTool({ api }: ToolEnv) {
  return tool({
    description: "Take a waiting party off the waitlist. The person approves it in the app before it is applied.",
    inputSchema: z.object({
      entryId: id.describe("Waitlist entry id, taken from listWaitlist"),
      date: date.optional().describe("The day whose waitlist the party is on. Default: today"),
    }),
    execute: async (input, { toolCallId }) => {
      const waiting = await api.get("/waitlist", { date: input.date });
      const entry = waiting.ok ? list(record(waiting.data).entries).find((row) => record(row).id === input.entryId) : undefined;
      const answer = await api.post(`/waitlist/${segment(input.entryId)}/cancel`, toolCallId);
      return answer.ok ? { ok: true as const, entry: entry && waitlistView(entry) } : fail(answer.code);
    },
  });
}
