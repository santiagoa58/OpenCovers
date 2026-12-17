import type { FileUIPart, UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { checkedAgainstTotals, listAsText, type ReadDocument, readFile, withFilesAsText } from "../src/lib/assistant/extract-text";
import type { GuestList } from "../src/lib/assistant/plan-tools";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const photo = (bytes: string): FileUIPart => ({
  type: "file",
  mediaType: "image/jpeg",
  filename: "sheet.jpg",
  url: `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`,
});

/** The document as a strict model answers it: every field there, null where the document leaves one out. */
function strictAnswer(document: ReadDocument) {
  const row = { tableNames: null, stayMinutes: null, note: null, unsure: null };
  return { date: null, stayMinutes: null, skipped: null, totals: null, ...document, rows: document.rows.map((party) => ({ ...row, ...party })) };
}

/** A model that answers every call with this document, as structured output, and keeps what it was asked. */
function reader(document: ReadDocument) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({ content: [{ type: "text", text: JSON.stringify(strictAnswer(document)) }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
  });
}

/** A made-up list: one time with two parties, and the total of its guests. */
const sheet = (guests: number[], stated: number): ReadDocument => ({
  rows: [
    { asWritten: "101 Ana Ruiz 3", name: "Ana Ruiz", guests: guests[0] ?? null, time: "16:00", note: "101" },
    { asWritten: "102 Bo Lind 2", name: "Bo Lind", guests: guests[1] ?? null, time: "16:00", note: "102" },
  ],
  date: "2030-05-10",
  skipped: ["4:00 PM", `TOTAL ${stated}`],
  totals: [{ label: "TOTAL", stated, rows: [0, 1] }],
});

/** Every object of a JSON schema that leaves a property out of `required`, by its path. */
function notRequired(schema: unknown, path = "$"): string[] {
  if (Array.isArray(schema)) return schema.flatMap((inner, i) => notRequired(inner, `${path}[${i}]`));
  if (schema === null || typeof schema !== "object") return [];
  const node = schema as { properties?: Record<string, unknown>; required?: string[] };
  const missing = Object.keys(node.properties ?? {}).filter((key) => !node.required?.includes(key));
  return [...missing.map((key) => `${path}.${key}`), ...Object.entries(schema).flatMap(([key, inner]) => notRequired(inner, `${path}.${key}`))];
}

describe("reading a file (ADR-0034)", () => {
  it("asks for every field of every object, as a model with a strict answer shape demands, and reads a null as left out", async () => {
    const model = reader({ rows: [{ asWritten: "Ana Ruiz", name: "Ana Ruiz", guests: null, time: null }] });
    const list = await readFile(photo("strict"), { model });
    const format = model.doGenerateCalls[0]?.responseFormat;
    expect(format?.type === "json" ? notRequired(format.schema) : ["no schema"]).toEqual([]);
    expect(list).toEqual({ rows: [{ asWritten: "Ana Ruiz", name: "Ana Ruiz", guests: null, time: null }] });
  });

  it("is one call: the file in, the parties out in the shape of the list, checked against the totals the file states", async () => {
    const model = reader(sheet([3, 2], 5));
    const list = await readFile(photo("one"), { model, timezone: "Europe/Madrid" });
    expect(model.doGenerateCalls).toHaveLength(1);
    const [call] = model.doGenerateCalls;
    expect(call?.responseFormat).toMatchObject({ type: "json" });
    expect(JSON.stringify(call?.prompt)).toContain('"mediaType":"image/jpeg"');
    expect(list.rows.map((row) => row.unsure ?? [])).toEqual([[], []]);
    expect(list).not.toHaveProperty("totals");
  });

  it("marks the guests of every row of a total that does not add up, in plain code", () => {
    const list = checkedAgainstTotals(sheet([3, 3], 5));
    expect(list.rows.map((row) => row.unsure)).toEqual([["guests"], ["guests"]]);
    expect(checkedAgainstTotals({ rows: [] }).rows).toEqual([]);
  });

  it("gives the assistant the parties one per line and every other line, with what was read without confidence marked", () => {
    const list: GuestList = { ...checkedAgainstTotals(sheet([3, 3], 5)) };
    const text = listAsText(list);
    expect(text).toContain("Date the document states: 2030-05-10");
    expect(text).toContain("16:00 | 3? | Ana Ruiz | 101");
    expect(text).toContain("Other lines:\n4:00 PM\nTOTAL 5");
  });

  it("puts the list in the file's place, keeps the person's words and text files, and reads one file once", async () => {
    let calls = 0;
    const extract = async (): Promise<GuestList> => {
      calls += 1;
      return { rows: [{ asWritten: "5:15 PM Lee 2", name: "Lee", guests: 2, time: "17:15" }] };
    };
    const message: UIMessage = {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "Add these for tomorrow" }, photo("two"), { type: "file", mediaType: "text/csv", url: "data:text/csv;base64,YQ==" }],
    };
    const first = await withFilesAsText([message], { model: reader({ rows: [] }) }, extract);
    const again = await withFilesAsText([message, { id: "a", role: "assistant", parts: [] }, message], { model: reader({ rows: [] }) }, extract);
    expect(calls).toBe(1);
    const [words, read, csv] = first[0]?.parts ?? [];
    expect(words).toEqual({ type: "text", text: "Add these for tomorrow" });
    expect(read).toMatchObject({ type: "text", text: expect.stringContaining("17:15 | 2 | Lee") });
    expect(read).toMatchObject({ text: expect.stringMatching(/^\[Attached file "sheet.jpg" [0-9a-f]{12}, as read from it\]\n/) });
    expect(csv).toMatchObject({ type: "file", mediaType: "text/csv" });
    expect(again[0]).toEqual(first[0]);
  });

  it("leaves a file it could not read as the file it is", async () => {
    const failing = async (): Promise<GuestList> => {
      throw new Error("refused");
    };
    const message: UIMessage = { id: "m2", role: "user", parts: [photo("three")] };
    const [kept] = await withFilesAsText([message], { model: reader({ rows: [] }) }, failing);
    expect(kept?.parts[0]).toMatchObject({ type: "file", mediaType: "image/jpeg" });
  });
});
