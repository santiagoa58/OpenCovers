import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { OUTCOME_UNKNOWN } from "./changes";
import { keptMessages } from "./kept-messages";
import { INTERRUPTED } from "./unfinished-calls";

const BYTES = `data:application/pdf;base64,${"QUJD".repeat(2000)}`;

const call = (state: string, extra: object = {}) =>
  ({ type: "tool-modifyReservation", toolCallId: "c1", state, input: { reservationId: "r1" }, ...extra }) as unknown as UIMessage["parts"][number];

const said = (parts: UIMessage["parts"]): UIMessage[] => [{ id: "m1", role: "assistant", parts }];

function only(messages: UIMessage[]) {
  return messages[0].parts[0] as unknown as Record<string, unknown>;
}

describe("what is kept of a conversation", () => {
  it("never holds the bytes of a file, only its name and kind", () => {
    const sent: UIMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "file", mediaType: "application/pdf", filename: "bookings.pdf", url: BYTES },
          { type: "file", mediaType: "image/jpeg", url: "data:image/jpeg;base64,QUJD" },
          { type: "text", text: "read this" },
        ],
      },
    ];

    const kept = keptMessages(sent);

    expect(kept[0].parts).toEqual([
      { type: "data-file-note", id: "file-0", data: { name: "bookings.pdf", mediaType: "application/pdf" } },
      { type: "data-file-note", id: "file-1", data: { mediaType: "image/jpeg" } },
      { type: "text", text: "read this" },
    ]);
    expect(JSON.stringify(kept)).not.toContain("base64");
    // The conversation in use still has its file.
    expect(sent[0].parts[0]).toMatchObject({ url: BYTES });
  });

  it("ends a call that was running, so it is never restored as running", () => {
    const kept = keptMessages(said([call("input-available")]));

    expect(only(kept)).toMatchObject({ state: "output-error", errorText: INTERRUPTED, input: { reservationId: "r1" } });
  });

  it("dismisses a change that waited for the person, so it can never be applied from a screen that is gone", () => {
    const kept = keptMessages(said([call("approval-requested", { approval: { id: "a1" } })]));

    expect(only(kept)).toMatchObject({ state: "output-denied", approval: { id: "a1", approved: false, reason: INTERRUPTED } });
  });

  it("calls a change they approved of unknown outcome, never dismissed", () => {
    const kept = keptMessages(said([call("approval-responded", { approval: { id: "a1", approved: true } })]));

    expect(only(kept)).toMatchObject({ state: "output-error", errorText: OUTCOME_UNKNOWN });
  });

  it("leaves a finished call and its answer as they were, and finishes a text that was still arriving", () => {
    const done = call("output-available", { output: { ok: true } });
    const kept = keptMessages(said([done, { type: "text", text: "Moved", state: "streaming" }]));

    expect(kept[0].parts[0]).toBe(done);
    expect(kept[0].parts[1]).toMatchObject({ text: "Moved", state: "done" });
  });

  it("keeps what is already kept as it is", () => {
    const once = keptMessages(said([call("input-available"), call("approval-requested", { toolCallId: "c2", approval: { id: "a" } })]));

    expect(keptMessages(once)).toEqual(once);
  });
});
