import { getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { isDocumentType } from "@/lib/assistant-files";
import { isAppTool } from "./app-tools";
import { toToolCall } from "./changes";

/** What the model is told about a change the person left undecided and moved on from. Not shown to the person. */
export const MOVED_ON = "The person wrote a new message instead of approving this change. It was not applied."; // i18n-ok

/** What the model is told of a call that was running here when the person pressed Stop. Not shown to the person. */
export const STOPPED = "The person stopped this before it was done."; // i18n-ok

/** The last thing the person said, when it carries a file and nothing has been answered since. */
export function unansweredTurn(messages: UIMessage[]): { message: UIMessage; index: number } | undefined {
  const index = messages.map((message) => message.role).lastIndexOf("user");
  const message = messages[index];
  if (!message?.parts.some((part) => part.type === "file")) return undefined;
  return messages.slice(index + 1).some((later) => later.parts.length > 0) ? undefined : { message, index };
}

export const fileNames = (message: UIMessage | undefined): string[] =>
  (message?.parts ?? []).flatMap((part) => (part.type === "file" ? [part.filename ?? ""] : []));

/** Whether a file that is not an image is part of the conversation. */
export const holdsDocument = (messages: UIMessage[]): boolean =>
  messages.some((message) => message.parts.some((part) => part.type === "file" && isDocumentType(part.mediaType)));

/** The calls that run here and have no result yet. */
export const runningHere = (messages: UIMessage[]): string[] =>
  (messages.at(-1)?.role === "assistant" ? (messages.at(-1)?.parts ?? []) : [])
    .map(toToolCall)
    .flatMap((call) => (call && isAppTool(call.name) && call.state === "input-available" ? [call.id] : []));

/** The last step asked for something that was done here, and everything it asked for has its result. */
export function answeredHere(messages: UIMessage[], toTell: ReadonlySet<string>): boolean {
  if (!lastAssistantMessageIsCompleteWithToolCalls({ messages })) return false;
  const parts = messages.at(-1)?.parts ?? [];
  return parts.slice(parts.map((part) => part.type).lastIndexOf("step-start") + 1).some((part) => isToolUIPart(part) && (isAppTool(getToolName(part)) || toTell.has(part.toolCallId)));
}

/** Rewrite the tool calls of a conversation that `change` returns something for. */
export function rewriteCalls(messages: UIMessage[], change: (part: Extract<UIMessage["parts"][number], { toolCallId: string }>) => object | null): UIMessage[] {
  return messages.map((message) => {
    let touched = false;
    const parts = message.parts.map((part) => {
      const next = isToolUIPart(part) ? change(part) : null;
      if (!next) return part;
      touched = true;
      return next as typeof part;
    });
    return touched ? { ...message, parts } : message;
  });
}
