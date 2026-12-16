import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "@/lib/toast";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TimeField } from "@/components/time-field";
import { Label } from "@/components/ui/label";
import { api, type Service } from "@/lib/api";
import { ALL_WEEKDAYS, WEEKDAYS } from "@/lib/weekdays";

interface ServiceFormValues {
  name: string;
  openStart: string;
  openEnd: string;
}

interface ServiceFormDialogProps {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Service | null;
}

export function ServiceFormDialog({
  venueId,
  open,
  onOpenChange,
  initial,
}: ServiceFormDialogProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);
  const [days, setDays] = useState<number[]>(ALL_WEEKDAYS);
  const [daysError, setDaysError] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ServiceFormValues>();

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
        name: editing ? (initial as Service).name : values.name,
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? t("setup.service.editTitle") : t("setup.service.addTitle")}</DialogTitle>
          <DialogDescription>
            {editing ? t("setup.service.editDescription") : t("setup.service.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="service-name">{t("setup.form.name")}</Label>
            <Input
              id="service-name"
              placeholder={t("setup.service.namePlaceholder")}
              disabled={editing}
              {...register("name", { required: t("setup.form.nameRequired") })}
            />
            {errors.name && (
              <p className="text-sm text-destructive">{errors.name.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="service-open">{t("setup.service.opens")}</Label>
              <Controller name="openStart" control={control} rules={{ required: t("setup.service.openRequired") }}
                render={({ field }) => (
                  <TimeField id="service-open" label={t("setup.service.opens")} value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
                )}
              />
              {errors.openStart && (
                <p className="text-sm text-destructive">{errors.openStart.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="service-close">{t("setup.service.closes")}</Label>
              <Controller name="openEnd" control={control} rules={{ required: t("setup.service.closeRequired") }}
                render={({ field }) => (
                  <TimeField id="service-close" label={t("setup.service.closes")} value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
                )}
              />
              {errors.openEnd && (
                <p className="text-sm text-destructive">{errors.openEnd.message}</p>
              )}
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("setup.service.days")}</legend>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d) => (
                <label
                  key={d.value}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm has-[:checked]:bg-primary has-[:checked]:text-primary-foreground"
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    aria-label={d.long}
                    checked={days.includes(d.value)}
                    onChange={(e) => toggleDay(d.value, e.target.checked)}
                  />
                  {d.short}
                </label>
              ))}
            </div>
            {daysError && (
              <p role="alert" className="text-sm text-destructive">
                {t("setup.service.daysRequired")}
              </p>
            )}
          </fieldset>

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? t("common.saving") : editing ? t("setup.form.saveChanges") : t("setup.services.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
