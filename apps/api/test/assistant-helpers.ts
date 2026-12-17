import { readUIMessageStream, simulateReadableStream, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import app from "../src/app";

export function send(who: { cookie: string } | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method,
    headers: {
      ...(who ? { cookie: who.cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

type Step = { text: string } | { tool: string; input: unknown; id?: string }[];

/** A model that answers each call with the next scripted step: some text, or one or more tool calls. */
export function scripted(...steps: Step[]) {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[Math.min(call, steps.length - 1)] ?? { text: "" };
      call += 1;
      if (Array.isArray(step)) {
        const toolCalls = step.map((toolCall, index) => ({
          type: "tool-call" as const,
          toolCallId: toolCall.id ?? `call-${call}-${index}`,
          toolName: toolCall.tool,
          input: JSON.stringify(toolCall.input),
        }));
        const finish = { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage };
        return { stream: simulateReadableStream({ chunks: [...toolCalls, finish] }) };
      }
      const chunks = [
        { type: "text-start" as const, id: "text-1" },
        { type: "text-delta" as const, id: "text-1", delta: step.text },
        { type: "text-end" as const, id: "text-1" },
        { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
      ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

export const userMessage = (text: string): UIMessage => ({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] });

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;
export const toolParts = (message: UIMessage) => message.parts.filter((part): part is ToolPart => "toolCallId" in part);

export interface Turn {
  status: number;
  raw: string;
  chunks: UIMessageChunk[];
  /** The conversation as the staff app would hold it after this answer. */
  messages: UIMessage[];
  assistant: UIMessage;
}

/** Sends the conversation and reads the answer the way `useChat` does, continuing the last assistant message. */
export async function chat(who: { cookie: string }, venueId: string, messages: UIMessage[], extra: Record<string, unknown> = {}): Promise<Turn> {
  const res = await send(who, "POST", `/v1/venues/${venueId}/assistant/chat`, { id: "chat-1", messages, ...extra });
  const raw = await res.text();
  if (res.status !== 200) return { status: res.status, raw, chunks: [], messages, assistant: userMessage("") };
  const chunks = raw
    .split("\n\n")
    .map((line) => line.replace(/^data: /, "").trim())
    .filter((line) => line !== "" && line !== "[DONE]")
    .map((line) => JSON.parse(line) as UIMessageChunk);
  const last = messages.at(-1);
  const continued = last?.role === "assistant" ? structuredClone(last) : undefined;
  let assistant: UIMessage | undefined;
  for await (const state of readUIMessageStream({ message: continued, stream: simulateReadableStream({ chunks }) })) {
    assistant = state;
  }
  if (!assistant) throw new Error(`the stream carried no message: ${raw}`);
  return { status: 200, raw, chunks, assistant, messages: [...(continued ? messages.slice(0, -1) : messages), assistant] };
}

/** What Apply and Dismiss do in the staff app: answer every approval the last assistant message is waiting for. */
export function decide(messages: UIMessage[], approved: boolean): UIMessage[] {
  const last = messages.at(-1);
  if (!last) return messages;
  return [
    ...messages.slice(0, -1),
    {
      ...last,
      parts: last.parts.map((part) =>
        "toolCallId" in part && part.state === "approval-requested"
          ? { ...part, state: "approval-responded", approval: { ...part.approval, approved } }
          : part,
      ),
    },
  ];
}

/** Everything the model was sent, call by call, as text. */
export const sentToModel = (model: MockLanguageModelV4) => JSON.stringify(model.doStreamCalls.map((call) => call.prompt));
