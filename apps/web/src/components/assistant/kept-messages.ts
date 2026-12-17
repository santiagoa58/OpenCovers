import type { FileUIPart, UIMessage } from "ai";
import { endUnfinished } from "./unfinished-calls";

/** What stays of a file that was sent: its name and kind, so the conversation still shows that one was. */
export const FILE_NOTE = "data-file-note";

export interface FileNote {
  type: typeof FILE_NOTE;
  /** Its place among the parts of the message, so two files of one name stay two. */
  id: string;
  data: { name?: string; mediaType: string };
}

export const isFileNote = (part: UIMessage["parts"][number]): part is UIMessage["parts"][number] & FileNote => part.type === FILE_NOTE;

function noteOf(file: FileUIPart, index: number): FileNote {
  return { type: FILE_NOTE, id: `file-${index}`, data: { name: file.filename, mediaType: file.mediaType } };
}

/** A text that was still arriving when the page closed is as far as it got. */
function settled(part: UIMessage["parts"][number]): UIMessage["parts"][number] {
  return (part.type === "text" || part.type === "reasoning") && part.state === "streaming" ? { ...part, state: "done" } : part;
}

/**
 * The conversation as it is written to storage, and as it comes back. A file is never written: a small note of its
 * name and kind stands in its place. What was not finished is ended, so what comes back is never running, and never
 * waits for a change to be applied (see `endUnfinished`). Keeping what is already kept changes nothing.
 */
export function keptMessages(messages: UIMessage[]): UIMessage[] {
  const withoutFiles = messages.map((message) => ({
    ...message,
    parts: message.parts.map((part, index) => (part.type === "file" ? noteOf(part, index) : settled(part))),
  }));
  return endUnfinished(withoutFiles);
}
