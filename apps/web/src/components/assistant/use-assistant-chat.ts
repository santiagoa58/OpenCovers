import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport, type FileUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from "ai";
import { useNavigation } from "@/components/layout/navigation";
import { assistantChatPath } from "@/lib/assistant-api";
import { useUiStore } from "@/stores/ui-store";
import { isAppTool, runAppTool, showsScreen } from "./app-tools";
import { answeredHere } from "./chat-turns";
import { recent } from "./conversation-history";
import { screenNow } from "./screen-now";
import { useBeside } from "./use-beside";

export type AssistantChat = ReturnType<typeof useChat>;

/** What goes to the server with each message, besides the conversation. Set on every render, read when one is sent. */
export interface RequestSettings {
  model: string | undefined;
  maxAttachmentBytes: number;
}

/** What the chat and the things that run beside it share without rendering again each time one of them changes. */
export interface ChatRefs {
  /** The conversation went away: a tool that was still reading then changes nothing and answers nothing. */
  gone: RefObject<boolean>;
  /** The calls that were running here when the person pressed Stop. */
  stopped: RefObject<Set<string>>;
  /** The held changes that were sent through the staff API, whose answer the model has not been sent. */
  toTell: RefObject<Set<string>>;
  requestSettings: RefObject<RequestSettings>;
}

/** The newest of the SDK's functions and of the conversation: the timers of held changes outlive the render that made them. */
export interface LatestChat {
  messages: AssistantChat["messages"];
  respond: AssistantChat["addToolApprovalResponse"];
  answer: AssistantChat["addToolOutput"];
}

export function useLatestChat(chat: AssistantChat): RefObject<LatestChat> {
  const latest = useRef<LatestChat>({ messages: chat.messages, respond: chat.addToolApprovalResponse, answer: chat.addToolOutput });
  latest.current = { messages: chat.messages, respond: chat.addToolApprovalResponse, answer: chat.addToolOutput };
  return latest;
}

export function useChatRefs(): ChatRefs {
  const gone = useRef(false);
  const stopped = useRef(new Set<string>());
  const toTell = useRef(new Set<string>());
  const requestSettings = useRef<RequestSettings>({ model: undefined, maxAttachmentBytes: 0 });
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return { gone, stopped, toTell, requestSettings };
}

/** The files of the person's latest message that has files. */
function latestFiles(messages: AssistantChat["messages"]): FileUIPart[] {
  for (const message of [...messages].reverse()) {
    const files = message.role === "user" ? message.parts.filter((part): part is FileUIPart => part.type === "file") : [];
    if (files.length) return files;
  }
  return [];
}

/**
 * The conversation with the assistant, and the tools of it that run on this device. `kept` is the conversation as it was
 * left, and goes on from there. Nothing is sent for it: what it was waiting for was ended when it was kept.
 */
export function useAssistantChat(venueId: string, kept: { id: string; messages: UIMessage[] }, refs: ChatRefs, showPanel: (open: boolean) => void): AssistantChat {
  const queryClient = useQueryClient();
  const beside = useBeside();
  const besideRef = useRef(beside);
  besideRef.current = beside;
  const navigation = useRef(useNavigation());
  navigation.current = useNavigation();
  const { gone, stopped, toTell, requestSettings } = refs;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: assistantChatPath(venueId),
        credentials: "same-origin",
        prepareSendMessagesRequest: ({ id, messages }) => {
          const { locale, timeFormat } = useUiStore.getState();
          const { model, maxAttachmentBytes } = requestSettings.current;
          // This request tells it, once, however it ends.
          toTell.current.clear();
          return { body: { id, messages: recent(messages, maxAttachmentBytes), locale, timeFormat, model, screen: screenNow(venueId) } };
        },
      }),
    [venueId, requestSettings, toTell],
  );

  // The answer of a tool is given with the function of the chat that asked, which only exists once the chat does.
  const answer = useRef<AssistantChat["addToolOutput"] | null>(null);
  const messages = useRef<AssistantChat["messages"]>([]);
  const attachments = () => ({ files: latestFiles(messages.current), model: requestSettings.current.model });
  const chat = useChat({
    id: kept.id,
    messages: kept.messages,
    transport,
    // Once every change of a step is approved or dismissed, the answers go to the server, which applies the approved ones.
    // The same goes for what was done here: the answer goes on once each has its result.
    sendAutomaticallyWhen: (current) => lastAssistantMessageIsCompleteWithApprovalResponses(current) || answeredHere(current.messages, toTell.current),
    onToolCall: ({ toolCall }) => {
      const { toolName: name, toolCallId, input } = toolCall;
      if (!isAppTool(name)) return;
      const closed = () => gone.current || stopped.current.has(toolCallId);
      // Not waited for: the answer may be given only after the stream that asked has gone on.
      // The panel covers the screen where it is not beside it: it steps aside while the person has something to do
      // there, and comes back with the answer.
      const leaveChat = () => !besideRef.current && showPanel(false);
      const returnToChat = () => !besideRef.current && showPanel(true);
      void runAppTool(name, input, { venueId, queryClient, closed, attachments, leaveChat, returnToChat }, navigation.current).then((output) => {
        if (closed()) return;
        if (showsScreen(name, output)) leaveChat();
        return answer.current?.({ tool: name, toolCallId, output });
      });
    },
  });
  answer.current = chat.addToolOutput;
  messages.current = chat.messages;
  return chat;
}
