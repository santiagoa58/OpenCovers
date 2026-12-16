import { useRef, useState } from "react";
import type { FloorCanvasHandle } from "@/components/floor/canvas-model";
import { useT } from "@/i18n";
import { toast } from "@/lib/toast";
import { arrangeStatus, type SaveFailure } from "./floor-arrange-status";
import { useFloorDraftStore } from "./floor-draft";
import type { useFloorData } from "./use-floor-data";
import { UNSAVED_TOAST, useFocusAfterSwap, useRevealSelected, useUnsavedReminder } from "./use-floor-editor-effects";
import { useFloorEdits } from "./use-floor-edits";
import { useFloorSave } from "./use-floor-save";

/** Everything the floor editor does while the floor is arranged: the selection, the edits, the save, leaving, and the words under the plan. */
export function useFloorArrange(venueId: string, plan: ReturnType<typeof useFloorData>) {
  const t = useT();
  const { tables, items, arranging, draft, count, shown } = plan;
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<FloorCanvasHandle>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const revealRef = useRef<string | null>(null);

  useUnsavedReminder(venueId, cardRef, barRef);
  useFocusAfterSwap(arranging, addRef, startRef);
  useRevealSelected(selected, shown, revealRef, canvasRef);

  const edits = useFloorEdits({ venueId, plan, canvasRef, barRef, revealRef, setSelected, setFailure });

  const leave = () => {
    setConfirmDiscard(false);
    setFailure(null);
    setSelected(null);
    toast.dismiss(UNSAVED_TOAST);
    useFloorDraftStore.getState().end(venueId);
  };
  const { saving, save } = useFloorSave({ venueId, tables, items, draft, count, setFailure, setSelected, onSaved: leave });

  const undo = () => {
    setSelected(null);
    useFloorDraftStore.getState().undo(venueId);
  };

  return {
    refs: { card: cardRef, canvas: canvasRef, bar: barRef, start: startRef, add: addRef },
    selected,
    setSelected,
    confirmDiscard,
    setConfirmDiscard,
    failure,
    saving,
    save,
    leave,
    undo,
    edits,
    status: arrangeStatus(t, arranging, failure, count),
  };
}
