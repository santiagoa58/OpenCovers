import { useRef, useState } from "react";
import type { LayoutDraft } from "./layout-draft";

/** The layout as it is being made, with every step kept so Undo can take it back. */
export function useLayoutDraft(start: LayoutDraft, onEdit: () => void) {
  const [draft, setDraft] = useState(start);
  const [history, setHistory] = useState<LayoutDraft[]>([]);
  const lastStep = useRef<string | null>(null);

  /** `step` names a run of small moves, which is undone as one. */
  function commit(next: LayoutDraft, step: string | null = null) {
    if (step === null || step !== lastStep.current) setHistory([...history, draft]);
    lastStep.current = step;
    setDraft(next);
    onEdit();
  }

  /** Takes back the last step. False when there is none. */
  function undo(): boolean {
    const previous = history.at(-1);
    if (!previous) return false;
    lastStep.current = null;
    setDraft(previous);
    setHistory(history.slice(0, -1));
    return true;
  }

  return { draft, history, commit, undo };
}
