import { create } from "zustand";
import type { CanvasItem } from "@/components/floor/floor-canvas";
import type { FloorItem, Table } from "@/lib/api";

export interface Place {
  x: number;
  y: number;
  rotation: number;
}

export interface PiecePlace extends Place {
  width: number;
  height: number;
}

/** A piece put on the plan while arranging. It has no id until it is saved, so it goes by a key of its own. */
export interface NewPiece extends PiecePlace {
  key: string;
  type: string;
  label: string;
}

/**
 * What arranging the floor has changed and not yet saved: where tables and saved pieces now stand, the pieces taken
 * away and the pieces added. A table or piece that is back where it is saved is not in it.
 */
export interface LayoutDraft {
  tables: Record<string, Place>;
  pieces: Record<string, PiecePlace>;
  removed: string[];
  added: NewPiece[];
}

export const EMPTY_DRAFT: LayoutDraft = { tables: {}, pieces: {}, removed: [], added: [] };

let newPieces = 0;
const NEW = "new-";
export const newPieceKey = () => `${NEW}${++newPieces}`;
export const isNewPiece = (id: string) => id.startsWith(NEW);

export const placeOfTable = (table: Table): Place => ({ x: table.posX, y: table.posY, rotation: table.rotation ?? 0 });
export const placeOfPiece = (item: FloorItem): PiecePlace => ({
  x: item.posX,
  y: item.posY,
  rotation: item.rotation ?? 0,
  width: item.width,
  height: item.height,
});

export const without = <T>(record: Record<string, T>, id: string): Record<string, T> => { // i18n-ok
  const { [id]: _gone, ...rest } = record;
  return rest;
};

/** Only what differs from what is saved is sent, so a table that was turned is not also told where it already is. */
export function changedFields<T extends Place>(next: T, saved: T): Partial<T> { // i18n-ok
  return Object.fromEntries(
    (Object.keys(next) as (keyof T)[]).filter((field) => next[field] !== saved[field]).map((field) => [field, next[field]]),
  ) as Partial<T>;
}

const samePlace = (a: Place, b: Place) => a.x === b.x && a.y === b.y && a.rotation === b.rotation;
const samePiece = (a: PiecePlace, b: PiecePlace) => samePlace(a, b) && a.width === b.width && a.height === b.height;

/**
 * The draft without what is no change: a table or a piece that stands where it is saved, and anything that is no
 * longer on the venue (a table deleted from the list above while the floor was being arranged).
 */
export function pruneDraft(draft: LayoutDraft, tables: Table[], items: FloorItem[]): LayoutDraft {
  const savedTables = new Map(tables.map((table) => [table.id, table]));
  const savedItems = new Map(items.map((item) => [item.id, item]));
  const removed = draft.removed.filter((id) => savedItems.has(id));
  return {
    tables: Object.fromEntries(
      Object.entries(draft.tables).filter(([id, place]) => {
        const saved = savedTables.get(id);
        return saved !== undefined && !samePlace(place, placeOfTable(saved));
      }),
    ),
    pieces: Object.fromEntries(
      Object.entries(draft.pieces).filter(([id, place]) => {
        const saved = savedItems.get(id);
        return saved !== undefined && !removed.includes(id) && !samePiece(place, placeOfPiece(saved));
      }),
    ),
    removed,
    added: draft.added,
  };
}

/** How many things a draft changes: each table and each piece counts once, however often it was moved. */
export const countChanges = (draft: LayoutDraft) =>
  Object.keys(draft.tables).length + Object.keys(draft.pieces).length + draft.removed.length + draft.added.length;

/** The plan as the draft leaves it, for drawing. */
export function applyDraft(
  draft: LayoutDraft,
  tables: Table[],
  items: FloorItem[],
): { tables: Table[]; items: CanvasItem[] } {
  return {
    tables: tables.map((table) => {
      const place = draft.tables[table.id];
      return place ? { ...table, posX: place.x, posY: place.y, rotation: place.rotation } : table;
    }),
    items: [
      ...items
        .filter((item) => !draft.removed.includes(item.id))
        .map((item) => {
          const place = draft.pieces[item.id];
          return place
            ? { ...item, posX: place.x, posY: place.y, rotation: place.rotation, width: place.width, height: place.height }
            : item;
        }),
      ...draft.added.map((piece) => ({
        id: piece.key,
        type: piece.type,
        label: piece.label,
        posX: piece.x,
        posY: piece.y,
        width: piece.width,
        height: piece.height,
        rotation: piece.rotation,
      })),
    ],
  };
}

/** One venue's floor being arranged: the draft, and the drafts before each change so the last one can be undone. */
interface ArrangeSession {
  draft: LayoutDraft;
  history: LayoutDraft[];
  /** What the last change was, when it was a step with the arrow keys: a run of steps is undone as one. */
  lastStep: string | null;
}

interface FloorDraftState {
  sessions: Record<string, ArrangeSession>;
  start: (venueId: string) => void;
  change: (venueId: string, draft: LayoutDraft, step?: string | null) => void;
  /** Puts a draft in place without a step to undo, and forgets the earlier ones: used while a save is under way. */
  replace: (venueId: string, draft: LayoutDraft) => void;
  undo: (venueId: string) => void;
  end: (venueId: string) => void;
  /** Drops every draft. A layout belongs to the person arranging it, so it does not outlive their session. */
  forget: () => void;
}

const MAX_HISTORY = 50;

/**
 * The floor layouts being arranged, by venue. It lives outside the editor because the Settings tabs take the editor
 * off the page when another tab is opened: the draft waits here and is there again on return. It is kept in memory
 * only, so a layout from an old session is never laid over a floor that has changed since.
 */
export const useFloorDraftStore = create<FloorDraftState>()((set) => ({
  sessions: {},
  start: (venueId) =>
    set((state) =>
      state.sessions[venueId]
        ? state
        : { sessions: { ...state.sessions, [venueId]: { draft: EMPTY_DRAFT, history: [], lastStep: null } } },
    ),
  change: (venueId, draft, step = null) =>
    set((state) => {
      const session = state.sessions[venueId];
      if (!session) return state;
      const sameRun = step !== null && step === session.lastStep;
      const history = sameRun ? session.history : [...session.history, session.draft].slice(-MAX_HISTORY);
      return { sessions: { ...state.sessions, [venueId]: { draft, history, lastStep: step } } };
    }),
  replace: (venueId, draft) =>
    set((state) =>
      state.sessions[venueId]
        ? { sessions: { ...state.sessions, [venueId]: { draft, history: [], lastStep: null } } }
        : state,
    ),
  undo: (venueId) =>
    set((state) => {
      const session = state.sessions[venueId];
      const previous = session?.history.at(-1);
      if (!session || !previous) return state;
      return {
        sessions: {
          ...state.sessions,
          [venueId]: { draft: previous, history: session.history.slice(0, -1), lastStep: null },
        },
      };
    }),
  end: (venueId) =>
    set((state) => {
      if (!state.sessions[venueId]) return state;
      const { [venueId]: _ended, ...sessions } = state.sessions;
      return { sessions };
    }),
  forget: () => set((state) => (Object.keys(state.sessions).length === 0 ? state : { sessions: {} })),
}));

/** How many layout changes of this venue are not saved. For anything outside the editor that should say so. */
export function useUnsavedLayoutChanges(venueId: string | null): number {
  return useFloorDraftStore((state) => {
    const session = venueId ? state.sessions[venueId] : undefined;
    return session ? countChanges(session.draft) : 0;
  });
}

// Closing or reloading the page with a layout that is not saved asks first, wherever in the app the person is.
if (typeof window !== "undefined") {
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  };
  let guarding = false;
  useFloorDraftStore.subscribe((state) => {
    const unsaved = Object.values(state.sessions).some((session) => countChanges(session.draft) > 0);
    if (unsaved === guarding) return;
    guarding = unsaved;
    if (unsaved) window.addEventListener("beforeunload", warn);
    else window.removeEventListener("beforeunload", warn);
  });
}
