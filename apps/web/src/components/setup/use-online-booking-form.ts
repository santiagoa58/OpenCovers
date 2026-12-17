import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import {
  parseForm,
  toForm,
  type FormErrors,
  type OnlineBooking,
  type OnlineBookingForm,
  type OnlineBookingSaved,
  type ThemeForm,
} from "@/lib/online-booking";
import { toast } from "@/lib/toast";
import { useSavedValue } from "./use-saved-value";

type Warnings = OnlineBookingSaved["warnings"];

/** The contrast ratio the server warned about for the light or the dark palette, or null when it did not warn. */
function lowContrastRatio(warnings: Warnings, dark: boolean): number | null {
  const warning = warnings.find((w) => w.code === "low_contrast" && (w.palette === "dark") === dark);
  return warning ? (warning.ratio ?? 0) : null;
}

function useSaveOnlineBooking(venueId: string, handlers: { onSaved: (warnings: Warnings) => void; onIncomplete: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: Parameters<typeof api.setOnlineBooking>[1]) => api.setOnlineBooking(venueId, update),
    onSuccess: ({ warnings, ...settings }) => {
      queryClient.setQueryData(["online-booking", venueId], settings);
      toast.success(t("onlinebooking.saved"));
      handlers.onSaved(warnings);
    },
    onError: (err) => {
      if (isApiError(err, "online_booking_incomplete")) {
        handlers.onIncomplete();
        return;
      }
      toast.error(
        isApiError(err, "forbidden")
          ? t("onlinebooking.forbidden")
          : errorMessage(err, t("onlinebooking.saveFailed")),
      );
    },
  });
}

/** What is typed in the online booking card, the checks on it, what the server said about it, and the save. */
export function useOnlineBookingForm(venueId: string, data: OnlineBooking, serviceNames: string[]) {
  const t = useT();
  const [form, setForm] = useState<OnlineBookingForm>(() => toForm(data));
  const [errors, setErrors] = useState<FormErrors>({});
  const [incomplete, setIncomplete] = useState(false);
  const [lowContrast, setLowContrast] = useState<number | null>(null);
  const [lowContrastDark, setLowContrastDark] = useState<number | null>(null);

  // Reset the form only when the saved server value changes, so a refetch that returns the same
  // settings does not wipe edits that are not saved yet.
  useSavedValue(data, (saved) => {
    setForm(toForm(saved));
    setErrors({});
    setIncomplete(false);
  });

  const save = useSaveOnlineBooking(venueId, {
    onSaved: (warnings) => {
      setIncomplete(false);
      setLowContrast(lowContrastRatio(warnings, false));
      setLowContrastDark(lowContrastRatio(warnings, true));
    },
    onIncomplete: () => {
      // The server kept online booking off: show that, and keep the other edits.
      setForm((f) => ({ ...f, enabled: data.enabled }));
      setIncomplete(true);
    },
  });

  function submit() {
    const result = parseForm(form, data, serviceNames);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setIncomplete(false);
    setLowContrast(null);
    setLowContrastDark(null);
    if (Object.keys(result.update).length === 0) {
      toast.info(t("onlinebooking.nothingToSave"));
      return;
    }
    save.mutate(result.update);
  }

  function setTheme(patch: Partial<ThemeForm>) {
    setForm({ ...form, theme: { ...form.theme, ...patch } });
  }

  return { form, setForm, errors, incomplete, lowContrast, lowContrastDark, saving: save.isPending, submit, setTheme };
}
