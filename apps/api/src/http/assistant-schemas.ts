import { z } from "zod";
import { screenSchema } from "../lib/assistant/screen";

/** A conversation longer than this is cut by the staff app before it is sent; the route refuses the rest. */
export const ASSISTANT_MAX_MESSAGES = 60;
/** The most text one message of the person may carry. */
export const ASSISTANT_MAX_USER_TEXT = 20_000;

/**
 * The body of the assistant chat. `messages` are AI SDK UI messages, checked part by part by the route with
 * `safeValidateUIMessages`. `id` is the staff app's id of the conversation, which only scopes the idempotency keys.
 * The body takes no venue id: the venue is the one in the path.
 */
export const assistantChatSchema = z.strictObject({
  id: z.string().min(1).max(100).optional(),
  model: z.string().min(1).max(120).optional(),
  messages: z.array(z.unknown()).min(1).max(ASSISTANT_MAX_MESSAGES),
  locale: z.enum(["en", "es"]).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  /** What the person has on screen as they write (`describeScreen`). */
  screen: screenSchema.optional(),
});

/** A list of parties to read: files only, a pasted text being a text file. The parts are checked like a chat's. */
export const assistantGuestListSchema = z.strictObject({
  model: z.string().min(1).max(120).optional(),
  files: z.array(z.unknown()).min(1).max(20),
});

/** A proposed change of the floor layouts, as the model called the tool. The tool's own schema checks `input`. */
export const assistantLayoutPreviewSchema = z.strictObject({
  tool: z.string().min(1).max(100),
  input: z.unknown(),
});

/** A proposed change of reservations, as the model called the tool. The tool's own schema checks `input`. */
export const assistantChangesPreviewSchema = z.strictObject({ input: z.unknown() });
