import { z } from "zod";
import type { UIMessage } from "ai";

/**
 * How the assistant's conversations sit in this browser's local storage: one entry for each conversation, one for
 * the conversation each restaurant has open, and one saying whose they are. Reads are checked, and a browser that
 * keeps nothing for the page (private mode, storage full) is never an error: the conversation lives on in memory.
 */

const PREFIX = "opencovers-assistant:";
export const OWNER = `${PREFIX}owner`;
const CHAT = `${PREFIX}chat:`;
const OPEN = `${PREFIX}open:`;

const messageSchema = z.object({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  metadata: z.unknown().optional(),
  parts: z.array(z.looseObject({ type: z.string() })),
});

const chatSchema = z.object({
  id: z.string().min(1),
  venueId: z.string().min(1),
  createdAt: z.number(),
  updatedAt: z.number(),
  messages: z.array(messageSchema).min(1),
});

/** A conversation as it is kept: what was said, not what was attached. */
export interface SavedChat extends Omit<z.infer<typeof chatSchema>, "messages"> {
  messages: UIMessage[];
}

/** The name of the entry for a conversation, and the other way round. */
export const chatEntry = (id: string) => CHAT + id;
export const openEntry = (venueId: string) => OPEN + venueId;
export const isChatEntry = (name: string) => name.startsWith(CHAT);
export const isOpenEntry = (name: string) => name.startsWith(OPEN);
export const isOurs = (name: string) => name.startsWith(PREFIX) && name !== OWNER;

function entryNames(): string[] {
  try {
    return Object.keys(localStorage).filter(isOurs);
  } catch {
    return [];
  }
}

export function readChat(name: string): SavedChat | null {
  try {
    const saved = chatSchema.safeParse(JSON.parse(localStorage.getItem(name) ?? "null"));
    // The schema only checks the shape of a part; the type of a message is the SDK's.
    return saved.success ? (saved.data as SavedChat) : null;
  } catch {
    return null;
  }
}

/** The conversation each restaurant had open, by restaurant. */
export function readOpen(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

export function readEverything(): { chats: Record<string, SavedChat>; open: Record<string, string> } {
  const chats: Record<string, SavedChat> = {};
  const open: Record<string, string> = {};
  for (const name of entryNames()) {
    if (isOpenEntry(name)) {
      const id = readOpen(name);
      if (id) open[name.slice(OPEN.length)] = id;
      continue;
    }
    const chat = readChat(name);
    // A conversation this build cannot read is no use to anybody, and it may name guests.
    if (chat) chats[chat.id] = chat;
    else removeEntry(name);
  }
  return { chats, open };
}

export function removeEntry(name: string): void {
  try {
    localStorage.removeItem(name);
  } catch {
    // Nothing could be written there either.
  }
}

/** False when the browser keeps nothing for this page. */
export function writeEntry(name: string, value: string): boolean {
  try {
    localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}

export function writeChat(chat: SavedChat): boolean {
  return writeEntry(chatEntry(chat.id), JSON.stringify(chat));
}

export function removeEverything(): void {
  for (const name of entryNames()) removeEntry(name);
}

/**
 * Say who is signed in. The conversations outlive the page, so if the next person here is somebody else they must
 * not find those of the one before. Answers whether they were forgotten.
 */
export function claimChats(userId: string): boolean {
  try {
    const forgotten = localStorage.getItem(OWNER) !== userId;
    if (forgotten) removeEverything();
    localStorage.setItem(OWNER, userId);
    return forgotten;
  } catch {
    // No storage: nothing was kept for anybody.
    return false;
  }
}
