import { create } from "zustand";
import {
  chatEntry,
  claimChats as claimEntries,
  isChatEntry,
  isOpenEntry,
  isOurs,
  openEntry,
  readChat,
  readEverything,
  readOpen,
  removeEntry,
  removeEverything,
  type SavedChat,
  writeChat,
  writeEntry,
} from "@/lib/assistant-chat-storage";

/**
 * The assistant's conversations of this device, written to local storage as they go, so a reload or a closed browser
 * does not end one. A restaurant has one conversation open; the others stay in its list of earlier chats until they
 * are deleted, the person signs out, or somebody else signs in. What is written is made by `keptMessages`: no file
 * ever reaches storage.
 */
interface ChatsState {
  chats: Record<string, SavedChat>;
  /** The conversation each restaurant has open, by restaurant. It may have nothing said in it yet. */
  open: Record<string, string>;
  /** Local storage refused the last write: what follows is kept only while this page is open. */
  unsaved: boolean;
  /** Keep what has been said. A conversation nothing was said in is not kept. */
  save: (venueId: string, id: string, messages: SavedChat["messages"]) => void;
  /** Start another conversation, leaving the one that was open in the list. */
  start: (venueId: string) => string;
  /** Go on with an earlier one. */
  resume: (venueId: string, id: string) => void;
  remove: (id: string) => void;
  /** Read one entry again after another tab of this browser wrote it. */
  reread: (name: string) => void;
  forget: () => void;
}

export const newChatId = () => crypto.randomUUID();

export const useChatsStore = create<ChatsState>()((set, get) => {
  const open = (venueId: string, id: string): boolean => {
    set({ open: { ...get().open, [venueId]: id } });
    return writeEntry(openEntry(venueId), id);
  };
  return {
    ...readEverything(),
    unsaved: false,
    save: (venueId, id, messages) => {
      const before = get().chats[id];
      if (messages.length === 0 || JSON.stringify(before?.messages) === JSON.stringify(messages)) return;
      const now = Date.now();
      const chat = { id, venueId, createdAt: before?.createdAt ?? now, updatedAt: now, messages };
      set({ chats: { ...get().chats, [id]: chat } });
      const pointed = get().open[venueId] === id || open(venueId, id);
      set({ unsaved: !(writeChat(chat) && pointed) });
    },
    start: (venueId) => {
      const id = newChatId();
      set({ unsaved: !open(venueId, id) });
      return id;
    },
    resume: (venueId, id) => set({ unsaved: !open(venueId, id) }),
    remove: (id) => {
      const { [id]: gone, ...chats } = get().chats;
      removeEntry(chatEntry(id));
      set({ chats });
      // The open one is replaced by an empty one, never left pointing at what is gone.
      if (gone && get().open[gone.venueId] === id) get().start(gone.venueId);
    },
    reread: (name) => {
      if (isChatEntry(name)) {
        const chat = readChat(name);
        const { [name.slice(chatEntry("").length)]: _old, ...others } = get().chats;
        set({ chats: chat ? { ...others, [chat.id]: chat } : others });
      } else if (isOpenEntry(name)) {
        const id = readOpen(name);
        const venueId = name.slice(openEntry("").length);
        const { [venueId]: _old, ...others } = get().open;
        set({ open: id ? { ...others, [venueId]: id } : others });
      }
    },
    forget: () => {
      removeEverything();
      set({ chats: {}, open: {}, unsaved: false });
    },
  };
});

// Two tabs on one device: the list of the one that did not write follows the one that did.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key && isOurs(event.key)) useChatsStore.getState().reread(event.key);
  });
}

/** Say who is signed in: the conversations of anybody else are forgotten. */
export function claimChats(userId: string): void {
  if (claimEntries(userId)) useChatsStore.getState().forget();
}
