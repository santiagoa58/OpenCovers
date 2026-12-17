import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { planDaysByMessage } from "./plan-days";

const worked = (id: string, tool: string, output: object): UIMessage =>
  ({ id, role: "assistant", parts: [{ type: `tool-${tool}`, toolCallId: `${id}-${tool}`, state: "output-available", input: {}, output }] }) as UIMessage;

describe("the plans a conversation worked on", () => {
  it("shows each day once, on the last message that worked on it", () => {
    const messages = [
      worked("a", "editSeatingPlan", { ok: true, date: "2030-06-01" }),
      worked("b", "editSeatingPlan", { ok: true, date: "2030-06-02" }),
      worked("c", "suggestSeatingPlan", { ok: true, date: "2030-06-01" }),
    ];
    expect([...planDaysByMessage(messages)]).toEqual([
      ["c", ["2030-06-01"]],
      ["b", ["2030-06-02"]],
    ]);
  });

  it("leaves out a call the plan refused, and tools that are not the plan's", () => {
    const messages = [worked("a", "editSeatingPlan", { ok: false, code: "plan_not_open", date: "2030-06-01" }), worked("b", "findReservations", { ok: true, date: "2030-06-01" })];
    expect(planDaysByMessage(messages).size).toBe(0);
  });
});
