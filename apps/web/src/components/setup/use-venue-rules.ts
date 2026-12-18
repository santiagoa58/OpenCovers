import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";
import { api, type VenueConfig } from "@/lib/api";
import { toast } from "@/lib/toast";
import { DEFAULT_RULES_FORM, rulesOf, rulesToConfig, saveFailureText, type RulesForm } from "./venue-rules";
import { useSavedValue } from "./use-saved-value";
import { useUnsavedGuard } from "./use-unsaved-guard";

/** The booking rules of a venue as typed, the way to change one of them, and the save. */
export function useVenueRules(venueId: string, config: VenueConfig) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RulesForm>(DEFAULT_RULES_FORM);

  useSavedValue(rulesOf(config), setForm);
  useUnsavedGuard(JSON.stringify(form) !== JSON.stringify(rulesOf(config)));

  const save = useMutation({
    mutationFn: async () => api.setConfig(venueId, rulesToConfig(form)),
    // TODO(setup): Only the config is updated. Booking rules change what is free, but "availability" and
    // "table-availability" are not read again, so free times stay as before for up to 30 seconds after saving.
    onSuccess: (saved) => {
      queryClient.setQueryData(["config", venueId], saved);
      toast.success(t("setup.venue.saved"));
    },
    onError: (err) => toast.error(saveFailureText(err, t)),
  });

  const change = (field: keyof RulesForm) => (value: string) => setForm((current) => ({ ...current, [field]: value }));
  return { form, change, save };
}
