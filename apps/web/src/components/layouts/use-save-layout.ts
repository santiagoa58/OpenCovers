import { useRef, useState } from "react";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import type { FloorLayout, Layouts } from "@/lib/api";
import { extrasInUse, withOwnExtras } from "@/lib/layouts";
import type { LayoutDraft } from "./layout-draft";
import { type LayoutEdit, nameProblemOf } from "./layout-edit";
import type { LayoutPick } from "./layout-pick";

/** What saving needs: the layout as it is being made and where it started, and what to do when it is saved. */
type Saving = {
  venueId: string;
  view: Layouts;
  edit: LayoutEdit;
  start: LayoutDraft;
  draft: LayoutDraft;
  name: string;
  onClose: () => void;
  /** Takes changes made just for a time on to the question of how long. */
  onUse?: (pick: LayoutPick) => void;
  onFailure: (failure: string | null) => void;
};

/** Saving a layout, or taking changes for a time on: the name is checked first, and somebody else's change is told. */
export function useSaveLayout({ venueId, view, edit, start, draft, name, onClose, onUse, onFailure }: Saving) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const [seen, setSeen] = useState(view);
  const [tried, setTried] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const nameProblem = nameProblemOf(edit, name, view, t);

  async function save() {
    setTried(true);
    if (nameProblem) {
      nameInput.current?.focus();
      return;
    }
    const { changes, extras } = draft;
    if (edit.kind === "time") {
      onUse?.({ layoutId: edit.layoutId, changes, extraTables: withOwnExtras(view.extraTables, start.extras, extras).filter((extra) => changes.extra.includes(extra.id)) });
      return;
    }
    const layout: FloorLayout = { id: edit.layout?.id ?? crypto.randomUUID(), name: name.trim(), changes };
    const part = (current: Layouts) => current.layouts.find((other) => other.id === layout.id);
    const make = (current: Layouts) => {
      const layouts = part(current) ? current.layouts.map((other) => (other.id === layout.id ? layout : other)) : [...current.layouts, layout];
      const own = withOwnExtras(current.extraTables, start.extras, extras);
      return { layouts, schedules: current.schedules, extraTables: extrasInUse({ layouts, choices: current.choices }, own) };
    };
    onFailure(null);
    const result = await actions.saveEdit(
      { seen, view, part, make },
      () => t(edit.layout ? "layouts.edit.saved" : "layouts.edit.savedNew", { name: layout.name }),
    );
    if ("failure" in result) {
      onFailure(result.failure);
      if (result.theirs) setSeen(result.theirs);
    } else onClose();
  }

  return { save, tried, nameProblem, nameInput, pending: actions.pending };
}
