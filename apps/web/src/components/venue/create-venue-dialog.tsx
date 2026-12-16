import { errorMessage } from "@/lib/error-message";
import { useState } from "react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { useT } from "@/i18n";
import { useUiStore } from "@/stores/ui-store";
import { timeZoneChoices } from "@/lib/timezones";
import { FieldMessage } from "@/components/form-parts";

interface CreateVenueValues {
  name: string;
  timezone: string;
}

export function CreateVenueDialog({ triggerLabel }: { triggerLabel?: string }) {
  const t = useT();
  const locale = useUiStore((state) => state.locale);
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateVenueValues>({
    defaultValues: { name: "", timezone: timeZoneChoices().detected },
  });

  const { options, detected: defaultTz } = timeZoneChoices();

  async function onSubmit(values: CreateVenueValues) {
    try {
      await api.createVenue({
        name: values.name,
        timezone: values.timezone,
        // The booking page starts in the language the owner uses in the app.
        locale,
      });
      await queryClient.invalidateQueries({ queryKey: ["venues"] });
      reset({ name: "", timezone: defaultTz });
      setOpen(false);
      toast.success(t("venue.create.created"));
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("venue.create.failed")) }); // i18n-ok
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{triggerLabel ?? t("venue.create.trigger")}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("venue.create.title")}</DialogTitle>
          <DialogDescription>
            {t("venue.create.description")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="venue-name">{t("venue.create.name")}</Label>
            <Input
              id="venue-name"
              placeholder={t("venue.create.namePlaceholder")}
              {...register("name", { required: t("venue.create.nameRequired") })}
            />
            {errors.name && (
              <FieldMessage>{errors.name.message}</FieldMessage>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t("venue.create.timezone")}</Label>
            <Controller
              name="timezone"
              control={control}
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t("venue.create.timezonePlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={isSubmitting} pendingLabel={t("venue.create.submitting")}>
              {t("venue.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
