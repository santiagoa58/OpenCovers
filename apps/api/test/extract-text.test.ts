import type { FileUIPart, UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS, extractText, withFilesAsText } from "../src/lib/assistant/extract-text";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const photo = (bytes: string): FileUIPart => ({
  type: "file",
  mediaType: "image/jpeg",
  filename: "sheet.jpg",
  url: `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`,
});

/** A model that answers every call with `text`, and keeps what it was asked. */
function writer(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
  });
}

describe("reading a file into text (ADR-0034)", () => {
  it("sends the file with the instructions that ask only for its words, and answers what came back", async () => {
    const model = writer("  4:00 PM | 101 Ana Ruiz | 3\n4:15 PM | [unreadable] | 2  ");
    const text = await extractText(photo("one"), { model });
    expect(text).toBe("4:00 PM | 101 Ana Ruiz | 3\n4:15 PM | [unreadable] | 2");
    const [call] = model.doGenerateCalls;
    expect(JSON.stringify(call?.prompt)).toContain(JSON.stringify(EXTRACTION_INSTRUCTIONS).slice(1, 60));
    const user = call?.prompt.find((message) => message.role === "user");
    expect(JSON.stringify(user?.content)).toContain('"mediaType":"image/jpeg"');
    expect(call?.tools ?? []).toEqual([]);
  });

  it("puts the text in the file's place, keeps the person's words and text files, and reads one file once", async () => {
    let calls = 0;
    const extract = async () => {
      calls += 1;
      return "5:15 PM | 204 Lee | 2";
    };
    const message: UIMessage = {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "Add these for tomorrow" }, photo("two"), { type: "file", mediaType: "text/csv", url: "data:text/csv;base64,YQ==" }],
    };
    const model = writer("");
    const first = await withFilesAsText([message], { model }, extract);
    const again = await withFilesAsText([message, { id: "a", role: "assistant", parts: [] }, message], { model }, extract);
    expect(calls).toBe(1);
    const [words, read, csv] = first[0]?.parts ?? [];
    expect(words).toEqual({ type: "text", text: "Add these for tomorrow" });
    expect(read).toMatchObject({ type: "text", text: expect.stringContaining("5:15 PM | 204 Lee | 2") });
    expect(read).toMatchObject({ text: expect.stringMatching(/^\[Attached file "sheet.jpg" [0-9a-f]{12}, as read from it\]\n/) });
    expect(csv).toMatchObject({ type: "file", mediaType: "text/csv" });
    expect(again[0]).toEqual(first[0]);
  });

  it("leaves a file it could not read as the file it is", async () => {
    const failing = async () => {
      throw new Error("refused");
    };
    const message: UIMessage = { id: "m2", role: "user", parts: [photo("three")] };
    const [kept] = await withFilesAsText([message], { model: writer("") }, failing);
    expect(kept?.parts[0]).toMatchObject({ type: "file", mediaType: "image/jpeg" });
  });
});
