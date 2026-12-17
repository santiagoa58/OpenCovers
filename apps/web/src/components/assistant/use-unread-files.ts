import { useEffect, useState } from "react";
import type { UIMessage } from "ai";
import { ATTACHMENT_REFUSED, chatErrorCode, FILE_KEPT, FILE_UNREADABLE } from "@/lib/assistant-api";
import { fileNames, unansweredTurn } from "./chat-turns";

/**
 * A file the server would not take, or the model could not read, would fail every later message too. So it leaves
 * the conversation with the message that brought it, unless that message also said something. Its name stays in
 * the notice. Only the turn that failed is touched: a file an earlier answer rests on stays.
 * Answers the names of the files that were not read, or null when the failure is no file's.
 */
export function useUnreadFiles(
  error: Error | undefined,
  messages: UIMessage[],
  setMessages: (update: (current: UIMessage[]) => UIMessage[]) => void,
): string[] | null {
  const errorCode = error ? chatErrorCode(error) : null;
  const fileProblem = errorCode === ATTACHMENT_REFUSED || errorCode === FILE_UNREADABLE || errorCode === FILE_KEPT;
  const [dropped, setDropped] = useState<{ error: Error; names: string[] }>();
  useEffect(() => {
    if (!error || !fileProblem || dropped?.error === error) return;
    const turn = unansweredTurn(messages);
    setDropped({ error, names: fileNames(turn?.message) });
    if (!turn) return;
    const parts = turn.message.parts.filter((part) => part.type !== "file");
    const said = parts.some((part) => part.type === "text" && part.text.trim());
    // The answer that failed left an empty message behind: it goes too.
    setMessages((current) =>
      current[turn.index] !== turn.message ? current : [...current.slice(0, turn.index), ...(said ? [{ ...turn.message, parts }] : [])],
    );
  }, [error, fileProblem, dropped, messages, setMessages]);
  // Until the effect has run, the names are still in the conversation.
  const unreadNames = dropped && dropped.error === error ? dropped.names : fileNames(unansweredTurn(messages)?.message);
  // With no file in the turn that failed, the failure is told like any other and can be tried again.
  return fileProblem && (unreadNames.length > 0 || errorCode === ATTACHMENT_REFUSED) ? unreadNames : null;
}
