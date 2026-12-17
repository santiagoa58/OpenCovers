import { useRef, useState } from "react";
import type { FloorCanvasHandle } from "@/components/floor/canvas-model";
import type { Layouts } from "@/lib/api";
import { isReady, type LayoutEdit, same, startDraft, startNameOf } from "./layout-edit";
import type { LayoutPick } from "./layout-pick";
import { useExtraTables } from "./use-extra-tables";
import { useLayoutDraft } from "./use-layout-draft";
import { useLayoutRoom, usePlaceTables, useReveal } from "./use-layout-tables";
import { useSaveLayout } from "./use-save-layout";
import { useTablePicking } from "./use-table-picking";

/** The room as the draft has it: what is picked, moved and added, and every step that Undo takes back. */
function useRoomEditing(venueId: string, start: ReturnType<typeof startDraft>, onEdit: () => void) {
  const canvas = useRef<FloorCanvasHandle>(null);
  const [moving, setMoving] = useState(false);
  const drafting = useLayoutDraft(start, onEdit);
  const { draft, commit } = drafting;
  const room = useLayoutRoom(venueId, draft);
  const picking = useTablePicking(draft, room.shown, canvas);
  const reveal = useReveal(canvas, room.shown);
  const moves = usePlaceTables(draft, room.normal, picking.byId, commit);
  const extra = useExtraTables(draft, room.shown, room.items, canvas, commit, (id) => {
    reveal.current = id;
    picking.selectOnly(id);
    picking.markSettled();
  });

  /** A change of the tables that are picked. */
  const settle = (next: typeof draft) => {
    commit(next);
    picking.markSettled();
  };
  const undo = () => {
    if (!drafting.undo()) return;
    setMoving(false);
    picking.markSettled();
  };
  return { canvas, moving, setMoving, ...drafting, undo, ...room, picking, moves, extra, settle };
}

/** Everything the editor of a layout shows and does, so each part of the screen can take what it needs from one place. */
export function useLayoutEditor(venueId: string, view: Layouts, edit: LayoutEdit, onClose: () => void, onUse?: (pick: LayoutPick) => void) {
  const [start] = useState(() => startDraft(view, edit));
  const startName = startNameOf(edit);
  const [name, setName] = useState(startName);
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const editing = useRoomEditing(venueId, start, () => setFailure(null));
  const saving = useSaveLayout({ venueId, view, edit, start, draft: editing.draft, name, onClose, onUse, onFailure: setFailure });
  const changed = !same(editing.draft, start);
  const dirty = changed || name.trim() !== startName;

  return {
    ...{ view, edit, name, setName, leaving, setLeaving, failure, editing, saving, onClose },
    ready: isReady(edit, editing.draft, changed, dirty),
    askToLeave: () => (dirty ? setLeaving(true) : onClose()),
  };
}

export type EditorState = ReturnType<typeof useLayoutEditor>;
