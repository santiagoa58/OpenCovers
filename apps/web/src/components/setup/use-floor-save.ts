import { useState, type Dispatch, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { nodeKey } from "@/components/floor/floor-canvas";
import { useT } from "@/i18n";
import type { FloorItem, Table } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { useFloorDraftStore, type LayoutDraft } from "./floor-draft";
import type { SaveFailure } from "./floor-arrange-status";
import { saveFloorDraft, startSaveRun, type SaveProgress } from "./floor-save";

/** Saves the draft of the floor and says how far it is. A failure is put in `setFailure`, so Retry sends only what is left. */
export function useFloorSave({ venueId, tables, items, draft, count, setFailure, setSelected, onSaved }: {
  venueId: string;
  tables: Table[] | undefined;
  items: FloorItem[] | undefined;
  draft: LayoutDraft;
  count: number;
  setFailure: (failure: SaveFailure | null) => void;
  setSelected: Dispatch<SetStateAction<string | null>>;
  onSaved: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState<SaveProgress | null>(null);

  const save = async () => {
    if (!tables || !items || saving || count === 0) return;
    const run = startSaveRun({
      venueId,
      queryClient,
      tables,
      items,
      draft,
      total: count,
      onProgress: (rest, progress) => {
        useFloorDraftStore.getState().replace(venueId, rest);
        setSaving(progress);
      },
      onPieceCreated: (key, id) => setSelected((now) => (now === nodeKey("item", key) ? nodeKey("item", id) : now)),
    });
    setFailure(null);
    setSaving({ done: 0, total: count });
    try {
      await saveFloorDraft(run);
      toast.success(t("floor.arrange.saved"));
      onSaved();
    } catch (err) {
      const fallback = run.adding ? t("setup.floor.addFailed") : t("floor.arrange.failedReason");
      setFailure({ saved: run.done, left: count - run.done, reason: errorMessage(err, fallback) });
    } finally {
      setSaving(null);
      for (const key of ["tables", "floor", "floor-items"]) void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  return { saving, save };
}
