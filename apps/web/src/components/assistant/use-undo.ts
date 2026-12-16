import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useT, type Translate } from "@/i18n";
import { api, ApiError, type Reservation } from "@/lib/api";
import { refreshVenueData } from "@/lib/assistant-api";
import { errorMessage, isApiError } from "@/lib/error-message";
import { changedCount, changeKind, text, undoChange, undoMany, type ToolCall } from "./changes";
import type { LayoutOutcome } from "./layout-changes";
import { useAssistantSession } from "./session";

/** Why Undo did not work, in words. */
function undoFailure(t: Translate, call: ToolCall, layout: LayoutOutcome | null, err: unknown): string {
  const by = layout && err instanceof ApiError && err.code === "layouts_changed" ? text(err.details?.by) : undefined;
  if (by) return t("assistant.layout.undoChanged", { name: by });
  if (changeKind(call) === "waitlistSeat" && isApiError(err, "invalid_transition")) return t("waitlist.unseatTooLate");
  return errorMessage(err, t("assistant.undoFailed"));
}

/** Takes an applied change back, and says how that went. */
export function useUndo(call: ToolCall, snapshot: Reservation | undefined, layout: LayoutOutcome | null) {
  const t = useT();
  const queryClient = useQueryClient();
  const { venueId, markUndone } = useAssistantSession();
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  const undoEach = async () => {
    const ids = await undoMany(venueId, call);
    markUndone(call.id, ids.length < changedCount(call) ? ids : undefined);
    if (ids.length === 0) setUndoError(t("assistant.undoFailed"));
  };

  const undoOne = async () => {
    if (layout) await api.undoLayouts(venueId, layout.view.version);
    else await undoChange(venueId, call, snapshot);
    markUndone(call.id);
  };

  const undo = async () => {
    setUndoing(true);
    setUndoError(null);
    try {
      if (call.name === "changeManyReservations") await undoEach();
      else await undoOne();
    } catch (err) {
      setUndoError(undoFailure(t, call, layout, err));
    } finally {
      setUndoing(false);
      void refreshVenueData(queryClient, venueId);
    }
  };

  return { undo, undoing, undoError };
}
