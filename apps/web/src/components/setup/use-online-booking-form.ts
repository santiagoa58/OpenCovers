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
import { useUnsavedGuard } from "./use-unsaved-guard";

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

type SaveHandlers = Parameters<typeof useSaveOnlineBooking>[1];

/**
 * The switch that turns online booking on or off. It saves at once, alone, so it never shows a state that is not
 * saved: while it is being saved it shows where it is going, otherwise what is saved.
 */
function useOnlineBookingSwitch(venueId: string, saved: boolean, handlers: SaveHandlers & { onTurn: () => void }) {
  const toggle = useSaveOnlineBooking(venueId, handlers);
  return {
    enabled: (toggle.isPending ? toggle.variables?.enabled : undefined) ?? saved,
    switching: toggle.isPending,
    setEnabled: (enabled: boolean) => {
      handlers.onTurn();
      toggle.mutate({ enabled });
    },
  };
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
  // settings does not wipe edits that are not saved yet. The switch saves by itself, so turning it leaves them too.
  useSavedValue({ ...data, enabled: null }, () => {
    setForm(toForm(data));
    setErrors({});
    setIncomplete(false);
  });

  // The switch is saved on its own, so it is not part of what can be left unsaved.
  useUnsavedGuard(JSON.stringify({ ...form, enabled: data.enabled }) !== JSON.stringify(toForm(data)));

  const handlers: SaveHandlers = {
    onSaved: (warnings) => {
      setIncomplete(false);
      setLowContrast(lowContrastRatio(warnings, false));
      setLowContrastDark(lowContrastRatio(warnings, true));
    },
    // The server kept online booking off, or refused a change that would leave guests nothing to book: say what is
    // missing, and keep the other edits.
    onIncomplete: () => setIncomplete(true),
  };
  const save = useSaveOnlineBooking(venueId, handlers);
  const onlineSwitch = useOnlineBookingSwitch(venueId, data.enabled, { ...handlers, onTurn: () => setIncomplete(false) });

  function submit() {
    // The switch is not part of what this button saves.
    const result = parseForm({ ...form, enabled: data.enabled }, data, serviceNames);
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

  const saving = save.isPending;
  return { form, setForm, errors, incomplete, lowContrast, lowContrastDark, saving, submit, setTheme, ...onlineSwitch };
}
