import { sql } from "drizzle-orm";
import type { UIMessage } from "ai";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { setAssistantModel } from "../src/lib/assistant/model";
import { APP_TOOLS } from "../src/lib/assistant/plan-tools";
import { assistantToolApproval } from "../src/lib/assistant/tools";
import { chat, scripted, sentToModel, toolParts, userMessage } from "./assistant-helpers";
import { DAY, layoutVenue } from "./layout-helpers";

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

describe("setSeatingRules", () => {
  it("is run by the staff app on the plan: the stream ends with the call, and nothing waits for approval", async () => {
    expect(APP_TOOLS).toContain("setSeatingRules");
    expect(assistantToolApproval({ toolCall: { toolName: "setSeatingRules" } })).toBe("not-applicable");
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const input = { date: DAY, shareUpTo: 1, mayShare: [["p1", "p2"]], keepApart: [["p1", "p3"]] };
    setAssistantModel(scripted([{ tool: "setSeatingRules", input, id: "rules" }], { text: "never asked" }));
    const turn = await chat(admin, v.id, [userMessage("seat the ones coming alone together, but not Al with Cy")]);
    expect(toolParts(turn.assistant)[0]).toMatchObject({ type: "tool-setSeatingRules", state: "input-available", input });
  });

  it("hands the model the app's answer: who has no table, why, and each option with what it would do", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const model = scripted({ text: "Cy is left without a table." });
    setAssistantModel(model);
    const output = {
      ok: true,
      withoutTable: [{ partyId: "p3", name: "Cy", guests: 1, time: "19:00", reason: "kept_apart" }],
      optionsForThePerson: [{ option: "seat_small_parties_together", shareUpTo: 2, tablesTheyWouldUse: 2, tablesOtherwise: 5, stillWithoutTable: 0 }],
    };
    const answer: UIMessage = {
      id: "a1",
      role: "assistant",
      parts: [{ type: "step-start" }, { type: "tool-setSeatingRules", toolCallId: "rules", state: "output-available", input: { date: DAY, shareUpTo: 1 }, output }],
    };
    await chat(admin, v.id, [userMessage("seat them together"), answer]);
    expect(sentToModel(model)).toContain('"reason":"kept_apart"');
    expect(sentToModel(model)).toContain('"tablesTheyWouldUse":2');
  });

  it("takes a rule back with null, so a new word of the person replaces the old one", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const input = { date: DAY, shareUpTo: null, otherTimes: null };
    setAssistantModel(scripted([{ tool: "setSeatingRules", input, id: "back" }], { text: "never asked" }));
    const turn = await chat(admin, v.id, [userMessage("nobody shares a table, and keep everyone's time")]);
    expect(toolParts(turn.assistant)[0]).toMatchObject({ type: "tool-setSeatingRules", state: "input-available", input });
  });

  it("refuses an instruction that is not one", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    setAssistantModel(scripted([{ tool: "setSeatingRules", input: { date: DAY, firstFrom: 1, keepApart: [["p1"]] }, id: "bad" }], { text: "No." }));
    const turn = await chat(admin, v.id, [userMessage("seat first everyone")]);
    expect(toolParts(turn.assistant)[0]).toMatchObject({ state: "output-error" });
  });
});
