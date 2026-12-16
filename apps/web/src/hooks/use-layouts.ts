import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { t } from "@/i18n";
import { ApiError, api, type LayoutChoose, type Layouts, type LayoutsSave } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import { onNowText } from "@/lib/layout-words";
import { toast } from "@/lib/toast";

const LIVE_REFRESH_MS = 20_000;

/** The floor layouts, with the one on at `at`. Without `at` it is the one on now, and it keeps asking. */
export function useLayouts(venueId: string | null, at?: { date: string; time: string }) {
  return useQuery({
    queryKey: ["layouts", venueId, at?.date ?? "now", at?.time ?? ""],
    queryFn: () => api.getLayouts(venueId as string, at),
    enabled: Boolean(venueId),
    refetchInterval: at ? false : LIVE_REFRESH_MS,
    placeholderData: keepPreviousData,
  });
}

/** Why a change of the layouts was refused, and what to do about it. */
export function layoutError(err: unknown, fallback: string): string {
  const details = err instanceof ApiError ? err.details : undefined;
  if (isApiError(err, "layouts_changed") && details?.by) return t("layouts.error.changed", { name: String(details.by) });
  return errorMessage(err, fallback);
}

/**
 * One thing edited in a form that stays open while others may change the layouts too. `part` is that thing, and `make`
 * puts the new one into the layouts as they are by then, so what someone else changed meanwhile stays.
 */
export interface LayoutsEdit {
  /** The layouts as the person saw them: when the form opened, or when they were last told of a change. */
  seen: Layouts;
  view: Layouts;
  part: (view: Layouts) => unknown;
  make: (view: Layouts) => Omit<LayoutsSave, "expectedVersion" | "dryRun">;
}

const samePart = ({ seen, part }: LayoutsEdit, view: Layouts) => JSON.stringify(part(seen)) === JSON.stringify(part(view));

/** Somebody else changed the very thing that was being edited. `theirs` is what is there now. */
class Overtaken extends Error {
  constructor(readonly theirs: Layouts) {
    super("overtaken");
  }
}

async function saveEdited(venueId: string, edit: LayoutsEdit): Promise<Layouts> {
  const send = (view: Layouts) => {
    if (!samePart(edit, view)) throw new Overtaken(view);
    return api.saveLayouts(venueId, { expectedVersion: view.version, ...edit.make(view) });
  };
  try {
    return await send(edit.view);
  } catch (err) {
    if (!isApiError(err, "layouts_changed")) throw err;
    return send(await api.getLayouts(venueId));
  }
}

/**
 * Every change of the layouts. Each one says what is true now, with Undo, and refreshes everything that shows a table.
 * A refusal is handed back as a sentence, to be shown next to what the person was doing.
 */
export function useLayoutActions(venueId: string) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[1] === venueId }),
    [queryClient, venueId],
  );

  const undo = useCallback(
    async (version: number) => {
      try {
        const view = await api.undoLayouts(venueId, version);
        toast.info(`${t("layouts.undone")} ${onNowText(view)}`);
      } catch (err) {
        toast.error(layoutError(err, t("undo.failed")));
      } finally {
        void refresh();
      }
    },
    [venueId, refresh],
  );

  const run = useCallback(
    async (work: () => Promise<Layouts>, say: (view: Layouts) => string): Promise<{ view: Layouts } | { failure: string; theirs?: Layouts }> => { // i18n-ok
      setPending(true);
      try {
        const view = await work();
        toast.success(say(view), { action: { label: t("common.undo"), onClick: () => void undo(view.version) } });
        return { view };
      } catch (err) {
        if (err instanceof Overtaken) {
          const name = err.theirs.undo?.by ?? t("layouts.error.someone");
          return { failure: t("layouts.error.overtaken", { name }), theirs: err.theirs };
        }
        return { failure: layoutError(err, t("layouts.error.save")) };
      } finally {
        setPending(false);
        void refresh();
      }
    },
    [undo, refresh],
  );

  return {
    pending,
    save: (body: LayoutsSave, say: (view: Layouts) => string) => run(() => api.saveLayouts(venueId, body), say),
    saveEdit: (edit: LayoutsEdit, say: (view: Layouts) => string) => run(() => saveEdited(venueId, edit), say),
    choose: (body: LayoutChoose, say: (view: Layouts) => string) => run(() => api.chooseLayout(venueId, body), say),
    drop: (choiceId: string, version: number, say: (view: Layouts) => string) => run(() => api.dropLayoutChoice(venueId, choiceId, version), say),
  };
}
