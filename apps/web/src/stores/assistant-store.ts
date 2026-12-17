import { create } from "zustand";

interface AssistantState {
  open: boolean;
  /** Open and not in the way: on a phone or a tablet the panel is a bar above the bottom navigation. */
  collapsed: boolean;
  setOpen: (open: boolean) => void;
  setCollapsed: (collapsed: boolean) => void;
  /** Whether it is answering, and how many changes wait for the person: what its button says while it is put away. */
  working: boolean;
  waiting: number;
  setActivity: (working: boolean, waiting: number) => void;
  /** Opens or closes; a collapsed panel is shown again instead. */
  toggle: () => void;
  /** The model picked last, for the chat and for reading a list. Undefined: the server's default. */
  model: string | undefined;
  setModel: (model: string) => void;
  /** The reservation open on the screen, which "this party" means to the assistant. */
  openReservation: string | null;
  /** Counts the assistant's changes that change how parties can be seated, so an open plan can look for tables again. */
  seatingChanges: number;
  seatingChanged: () => void;
  setOpenReservation: (id: string | null) => void;
}

/**
 * Whether the assistant panel is open, and whether it is out of the way. Kept apart from the UI store on purpose: that
 * store is written to localStorage, and a panel left open is not something to find again after a reload. The
 * conversations are kept, but in their own store (`assistant-chats-store.ts`).
 */
export const useAssistantStore = create<AssistantState>()((set) => ({
  open: false,
  collapsed: false,
  setOpen: (open) => set({ open, collapsed: false }),
  setCollapsed: (collapsed) => set({ collapsed }),
  working: false,
  waiting: 0,
  setActivity: (working, waiting) => set({ working, waiting }),
  toggle: () => set((state) => (state.open && state.collapsed ? { collapsed: false } : { open: !state.open, collapsed: false })),
  model: undefined,
  setModel: (model) => set({ model }),
  openReservation: null,
  seatingChanges: 0,
  seatingChanged: () => set((state) => ({ seatingChanges: state.seatingChanges + 1 })),
  setOpenReservation: (openReservation) => set({ openReservation }),
}));
