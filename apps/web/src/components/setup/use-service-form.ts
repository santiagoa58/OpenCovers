import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useT } from "@/i18n";
import { api, type Service } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { ALL_WEEKDAYS } from "@/lib/weekdays";

export interface ServiceFormValues {
  name: string;
  openStart: string;
  openEnd: string;
}

/** The form of the add and edit service dialog: what is typed, the chosen days, and the submit. */
export function useServiceForm({ venueId, open, initial, onOpenChange }: {
  venueId: string;
  open: boolean;
  initial?: Service | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);
  const [days, setDays] = useState<number[]>(ALL_WEEKDAYS);
  const [daysError, setDaysError] = useState(false);
  const form = useForm<ServiceFormValues>();
  const { reset, setError } = form;

  useEffect(() => {
    if (open) {
      setDays(initial?.days?.length ? initial.days : ALL_WEEKDAYS);
      setDaysError(false);
      reset({
        name: initial?.name ?? "",
        openStart: initial?.openStart ?? "12:00",
        openEnd: initial?.openEnd ?? "16:00",
      });
    }
  }, [open, initial, reset]);

  function toggleDay(day: number, on: boolean) {
    setDaysError(false);
    setDays((current) =>
      on ? [...new Set([...current, day])].sort((a, b) => a - b) : current.filter((d) => d !== day),
    );
  }

  async function onSubmit(values: ServiceFormValues) {
    if (days.length === 0) {
      setDaysError(true);
      return;
    }
    try {
      await api.upsertService(venueId, {
        name: initial ? initial.name : values.name,
        openStart: values.openStart,
        openEnd: values.openEnd,
        days,
      });
      await queryClient.invalidateQueries({ queryKey: ["services", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
      toast.success(editing ? t("setup.service.updated") : t("setup.service.added"));
      onOpenChange(false);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("setup.service.saveFailed")) }); // i18n-ok
    }
  }

  return { form, editing, days, daysError, toggleDay, submit: form.handleSubmit(onSubmit) };
}
