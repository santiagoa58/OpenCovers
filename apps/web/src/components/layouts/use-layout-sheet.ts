import { useState } from "react";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import type { LayoutChoice, Layouts } from "@/lib/api";
import { layoutName, onNowText, plannedText } from "@/lib/layout-words";
import type { LayoutEdit } from "./layout-edit";
import type { LayoutPick } from "./layout-pick";

/** The choice of the layout: what was picked, what is being edited, and picking again or dropping a choice. */
export function useLayoutSheet(venueId: string, view: Layouts, date: string | null, onClose: () => void) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const [pick, setPick] = useState<LayoutPick | null>(null);
  const [edit, setEdit] = useState<LayoutEdit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { on } = view;

  async function drop(choice: LayoutChoice) {
    setFailure(null);
    const planned = Date.parse(choice.startsAt) > Date.now();
    const result = await actions.drop(choice.id, view.version, (after) =>
      planned ? t("layouts.said.plannedGone", { name: layoutName(view, choice.layoutId, Boolean(choice.changes)), date: plannedText(choice) }) : onNowText(after),
    );
    if ("failure" in result) setFailure(result.failure);
    else if (!planned) onClose();
  }

  function choose(layoutId: string | null) {
    const chosen = view.choices.find((choice) => choice.id === on.choiceId);
    // What would be on anyway needs no choice of its own: the one that is on now ends, and it comes back.
    if (!date && chosen && on.otherwise && !on.otherwise.changed && on.otherwise.layoutId === layoutId) void drop(chosen);
    else setPick({ layoutId });
  }

  return { pending: actions.pending, pick, setPick, edit, setEdit, failure, drop, choose };
}

export type LayoutSheetState = ReturnType<typeof useLayoutSheet>;
