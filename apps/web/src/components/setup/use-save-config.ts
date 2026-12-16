import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import { toast } from "@/lib/toast";

export type ConfigUpdate = Parameters<typeof api.setConfig>[1];

/**
 * Saves some fields of the venue's settings, keeps what the server answered and says it was saved. A card that saves
 * its switch on its own and the rest of its fields with its button uses one of these for each.
 */
export function useSaveConfig(venueId: string, savedMessage: string, onSaved?: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: ConfigUpdate) => api.setConfig(venueId, update),
    onSuccess: (saved) => {
      queryClient.setQueryData(["config", venueId], saved);
      onSaved?.();
      toast.success(savedMessage);
    },
    onError: (err) => {
      toast.error(
        isApiError(err, "forbidden") ? t("setup.venue.forbidden") : errorMessage(err, t("setup.venue.saveFailed")),
      );
    },
  });
}
