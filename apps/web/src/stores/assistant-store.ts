import { create } from "zustand";

interface AssistantState {
  open: boolean;
  setOpen: (open: boolean) => void;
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
 * Whether the assistant panel is open. Kept apart from the UI store on purpose: that store is written to
 * localStorage, and nothing about the assistant is kept in the browser.
 */
export const useAssistantStore = create<AssistantState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
  model: undefined,
  setModel: (model) => set({ model }),
  openReservation: null,
  seatingChanges: 0,
  seatingChanged: () => set((state) => ({ seatingChanges: state.seatingChanges + 1 })),
  setOpenReservation: (openReservation) => set({ openReservation }),
}));
