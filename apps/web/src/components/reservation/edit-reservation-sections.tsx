import { Controller, type Control, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TimeField } from "@/components/time-field";
import type { HoursWindow } from "@/components/time-field-options";
import { FieldMessage, FormSection } from "@/components/form-parts";
import { ConsentSelect } from "@/components/reservation/consent-select";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { useT } from "@/i18n";
import { NO_RATING, type EditValues } from "./edit-reservation-values";

type SectionProps = { control: Control<EditValues> };

/** The date, the time and the size of the party. They stay as they were once the visit is over. */
export function WhenSection({
  control, errors, locked, slotMinutes, hours,
}: SectionProps & { errors: FieldErrors<EditValues>; locked: boolean; slotMinutes: number; hours: HoursWindow[] }) {
  const t = useT();
  return (
    <FormSection title={t("reservation.section.when")}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="edit-date">{t("reservation.edit.date")}</Label>
          <Controller
            name="date"
            control={control}
            rules={{ required: true }}
            render={({ field }) => (
              <DateField id="edit-date" label={t("reservation.edit.date")} value={field.value} onChange={field.onChange} disabled={locked} />
            )}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-time">{t("reservation.edit.time")}</Label>
          <Controller
            name="time"
            control={control}
            rules={{ required: true }}
            render={({ field }) => (
              <TimeField
                id="edit-time"
                label={t("reservation.edit.time")}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                disabled={locked}
                step={slotMinutes}
                hours={hours}
                className="w-[8.75rem] sm:w-40"
              />
            )}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <span className="block text-sm leading-none font-medium">{t("reservation.partySize")}</span>
        <Controller
          name="partySize"
          control={control}
          rules={{ validate: (value) => Number.isFinite(value) && value >= 1 }}
          render={({ field }) => (
            <PartySizeField
              id="edit-party-size"
              label={t("reservation.partySize")}
              value={field.value}
              onChange={field.onChange}
              disabled={locked}
              invalid={Boolean(errors.partySize)}
            />
          )}
        />
        {errors.partySize && <FieldMessage>{t("reservation.atLeastOne")}</FieldMessage>}
      </div>
      <p className="text-xs text-muted-foreground">{t("reservation.edit.scheduleHelp")}</p>
    </FormSection>
  );
}

export function GuestSection({ control, register }: SectionProps & { register: UseFormRegister<EditValues> }) {
  const t = useT();
  return (
    <FormSection title={t("reservation.section.guest")}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="edit-guest-name">{t("reservation.guestName")}</Label>
          <Input id="edit-guest-name" maxLength={200} autoComplete="off" {...register("name")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-consent">{t("reservation.contactConsent")}</Label>
          <Controller
            name="consent"
            control={control}
            render={({ field }) => <ConsentSelect id="edit-consent" value={field.value} onChange={field.onChange} />}
          />
        </div>
      </div>
    </FormSection>
  );
}

export function NotesSection({
  control,
  register,
  maxLength,
  originalCommentary,
}: SectionProps & { register: UseFormRegister<EditValues>; maxLength: number; originalCommentary: string | null | undefined }) {
  const t = useT();
  return (
    <FormSection title={t("reservation.section.notes")}>
      <StaffNoteField id="edit-commentary" maxLength={maxLength} originalCommentary={originalCommentary} inputProps={register("commentary")} />
      <div className="space-y-1.5">
        <Label>{t("reservation.edit.rating")}</Label>
        <Controller
          name="rating"
          control={control}
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger className="w-full sm:w-48" aria-label={t("reservation.edit.rating")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_RATING}>{t("reservation.edit.noRating")}</SelectItem>
                {[1, 2, 3, 4, 5].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
    </FormSection>
  );
}
