import { useT } from "@/i18n";
import { Controller, type Control, type FieldError } from "react-hook-form";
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
import type { Service } from "@/lib/api";
import { FieldMessage } from "@/components/form-parts";
import { submitLabel } from "./dialog-submit-label";
import { ServiceDaysField } from "./service-days-field";
import { useServiceForm, type ServiceFormValues } from "./use-service-form";

interface ServiceFormDialogProps {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Service | null;
}

/** The opening or closing time of a service. */
function ServiceTimeField({ id, name, label, requiredText, control, error }: {
  id: string;
  name: "openStart" | "openEnd";
  label: string;
  requiredText: string;
  control: Control<ServiceFormValues>;
  error?: FieldError;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Controller name={name} control={control} rules={{ required: requiredText }}
        render={({ field }) => (
          <TimeField id={id} label={label} value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
        )}
      />
      {error && <FieldMessage>{error.message}</FieldMessage>}
    </div>
  );
}

export function ServiceFormDialog({
  venueId,
  open,
  onOpenChange,
  initial,
}: ServiceFormDialogProps) {
  const t = useT();
  const { form, editing, days, daysError, toggleDay, submit } = useServiceForm({ venueId, open, initial, onOpenChange });
  const { register, control, formState: { errors, isSubmitting } } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? t("setup.service.editTitle") : t("setup.service.addTitle")}</DialogTitle>
          <DialogDescription>
            {editing ? t("setup.service.editDescription") : t("setup.service.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="service-name">{t("setup.form.name")}</Label>
            <Input
              id="service-name"
              placeholder={t("setup.service.namePlaceholder")}
              disabled={editing}
              {...register("name", { required: t("setup.form.nameRequired") })}
            />
            {errors.name && <FieldMessage>{errors.name.message}</FieldMessage>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ServiceTimeField id="service-open" name="openStart" label={t("setup.service.opens")} requiredText={t("setup.service.openRequired")} control={control} error={errors.openStart} />
            <ServiceTimeField id="service-close" name="openEnd" label={t("setup.service.closes")} requiredText={t("setup.service.closeRequired")} control={control} error={errors.openEnd} />
          </div>

          <ServiceDaysField days={days} error={daysError} onToggle={toggleDay} />

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={isSubmitting} pendingLabel={t("common.saving")}>
              {submitLabel(t, editing, "setup.services.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
