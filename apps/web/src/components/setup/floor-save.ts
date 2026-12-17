import type { QueryClient } from "@tanstack/react-query";
import { api, type FloorItem, type Table } from "@/lib/api";
import {
  changedFields,
  placeOfPiece,
  placeOfTable,
  without,
  type LayoutDraft,
  type NewPiece,
} from "./floor-draft";

export interface SaveProgress {
  done: number;
  total: number;
}

/** The state of one save of the draft. The save keeps `rest`, `done` and `adding` up to date as it goes, so after a failure they say how far it got. */
export interface SaveRun {
  venueId: string;
  queryClient: QueryClient;
  tables: Table[];
  items: FloorItem[];
  draft: LayoutDraft;
  total: number;
  /** What is still to be saved, and how many things are saved. */
  rest: LayoutDraft;
  done: number;
  /** True once the first new piece is being made: a failure from then on is about adding. */
  adding: boolean;
  /** Called after each saved thing, with what is left of the draft. */
  onProgress: (rest: LayoutDraft, progress: SaveProgress) => void;
  /** A new piece now has an id of its own. */
  onPieceCreated: (key: string, id: string) => void;
}

export function startSaveRun(
  setup: Omit<SaveRun, "rest" | "done" | "adding">,
): SaveRun {
  return { ...setup, rest: setup.draft, done: 0, adding: false };
}

function keep(run: SaveRun, next: LayoutDraft, saved = true) {
  run.rest = next;
  if (saved) run.done += 1;
  run.onProgress(next, { done: run.done, total: run.total });
}

function setTables(run: SaveRun, change: (list: Table[]) => Table[]) {
  run.queryClient.setQueryData<{ tables: Table[] }>(["tables", run.venueId], (old) => (old ? { ...old, tables: change(old.tables) } : old));
}

function setItems(run: SaveRun, list: FloorItem[]) {
  run.queryClient.setQueryData<{ items: FloorItem[] }>(["floor-items", run.venueId], { items: list });
}

async function saveTables(run: SaveRun) {
  for (const [id, place] of Object.entries(run.draft.tables)) {
    const saved = run.tables.find((table) => table.id === id);
    if (!saved) continue;
    await api.updateTableLayout(run.venueId, id, changedFields(place, placeOfTable(saved)));
    setTables(run, (list) => list.map((table) => (table.id === id ? { ...table, posX: place.x, posY: place.y, rotation: place.rotation } : table)));
    keep(run, { ...run.rest, tables: without(run.rest.tables, id) });
  }
}

async function saveMovedPieces(run: SaveRun) {
  for (const [id, place] of Object.entries(run.draft.pieces)) {
    const saved = run.items.find((item) => item.id === id);
    if (!saved) continue;
    setItems(run, (await api.updateFloorItemLayout(run.venueId, id, changedFields(place, placeOfPiece(saved)))).items);
    keep(run, { ...run.rest, pieces: without(run.rest.pieces, id) });
  }
}

async function removePieces(run: SaveRun) {
  for (const id of run.draft.removed) {
    setItems(run, (await api.deleteFloorItem(run.venueId, id)).items);
    keep(run, { ...run.rest, removed: run.rest.removed.filter((other) => other !== id) });
  }
}

async function addPiece(run: SaveRun, piece: NewPiece) {
  run.adding = true;
  const before = new Set((run.queryClient.getQueryData<{ items: FloorItem[] }>(["floor-items", run.venueId])?.items ?? []).map((item) => item.id));
  const made = await api.addFloorItem(run.venueId, { type: piece.type, label: piece.label, width: piece.width, height: piece.height });
  const created = made.items.find((item) => !before.has(item.id)) ?? made.items[made.items.length - 1];
  setItems(run, made.items);
  const added = run.rest.added.filter((other) => other.key !== piece.key);
  if (!created) {
    keep(run, { ...run.rest, added });
    return;
  }
  // The piece now exists, where the engine put it. Until it is placed it is a saved piece that has still to
  // be moved, so a failure here leaves that one move in the draft and no second copy is made on Retry.
  const { key: _key, type: _type, label: _label, ...place } = piece;
  keep(run, { ...run.rest, added, pieces: { ...run.rest.pieces, [created.id]: place } }, false);
  run.onPieceCreated(piece.key, created.id);
  setItems(run, (await api.updateFloorItemLayout(run.venueId, created.id, { x: place.x, y: place.y, rotation: place.rotation })).items);
  keep(run, { ...run.rest, pieces: without(run.rest.pieces, created.id) });
}

/**
 * Sends the draft one request at a time: tables, moved pieces, removed pieces, then new pieces. Each thing that is
 * saved leaves the draft at once, so after a failure the draft holds exactly what is still to be saved.
 */
export async function saveFloorDraft(run: SaveRun) {
  await saveTables(run);
  await saveMovedPieces(run);
  await removePieces(run);
  for (const piece of run.draft.added) await addPiece(run, piece);
}
