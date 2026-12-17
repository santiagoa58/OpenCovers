import { errorMessage } from "@/lib/error-message";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { Controller, useForm } from "react-hook-form";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TimeField } from "@/components/time-field";
import { FieldMessage, FormSection, StickyFooter } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useVenueConfig } from "@/hooks/use-venue-config";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConsentSelect } from "@/components/reservation/consent-select";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { api, COMMENTARY_MAX, type Consent, type Reservation } from "@/lib/api";
import { formatReservationCommentary, parseReservationCommentary } from "@/lib/reservation-commentary";

interface EditValues {
  name: string;
  date: string;
  time: string;
  partySize: number;
  consent: Consent;
  rating: string;
  commentary: string;
}

const NO_RATING = "none";

function toValues(reservation: Reservation | null): EditValues {
  return {
    name: reservation?.guest.name ?? "",
    date: reservation?.date ?? "",
    time: reservation?.time ?? "",
    partySize: reservation?.partySize ?? 1,
    consent: reservation?.guest.consent ?? "unknown",
    rating: reservation?.rating ? String(reservation.rating) : NO_RATING,
    commentary: parseReservationCommentary(reservation?.commentary).note ?? "",
  };
}

export function EditReservationDialog({
  venueId,
  reservation,
  onOpenChange,
}: {
  venueId: string;
  reservation: Reservation | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceEdited } = useReservationActions(venueId);
  const { data: config } = useVenueConfig(venueId);
  const bookingDetails = formatReservationCommentary(reservation?.commentary, "");
  const staffNoteMax = Math.max(0, COMMENTARY_MAX - (bookingDetails ? bookingDetails.length + "\nStaff note: ".length : 0));
  const {
    handleSubmit,
    reset,
    control,
    register,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EditValues>({ defaultValues: toValues(reservation) });

  useEffect(() => {
    reset(toValues(reservation));
  }, [reservation, reset]);

  async function onSubmit(values: EditValues) {
    if (!reservation) return;
    try {
      await api.modifyReservation(venueId, reservation.id, {
        date: values.date,
        time: values.time,
        partySize: values.partySize,
        guest: { name: values.name.trim(), consent: values.consent },
        rating: values.rating === NO_RATING ? null : Number(values.rating),
        commentary: formatReservationCommentary(reservation.commentary, values.commentary),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agenda", venueId] }),
        queryClient.invalidateQueries({ queryKey: ["floor", venueId] }),
        queryClient.invalidateQueries({ queryKey: ["availability", venueId] }),
        queryClient.invalidateQueries({ queryKey: ["pacing", venueId] }),
        queryClient.invalidateQueries({ queryKey: ["reservation", venueId, reservation.id] }),
        queryClient.invalidateQueries({ queryKey: ["table-availability", venueId] }),
        queryClient.invalidateQueries({ queryKey: ["layouts", venueId] }),
      ]);
      announceEdited(reservation, t("reservation.edit.done"));
      onOpenChange(false);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to Save, until the next try.
      setError("root", { message: errorMessage(err, t("reservation.edit.failed")) }); // i18n-ok
    }
  }

  const locked = reservation?.status === "attended";

  return (
    <Dialog open={reservation !== null} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-xl"
        // Nothing is focused for the person on open: the first control is a date or a size, and a ring on it reads as a choice already made.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("reservation.edit.title")}</DialogTitle>
          <DialogDescription>
            {reservation?.guest.name
              ? t("reservation.edit.description", { name: reservation.guest.name })
              : t("reservation.edit.descriptionUnnamed")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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
                      step={config?.slotIntervalMinutes || 15}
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
                  render={({ field }) => (
                    <ConsentSelect id="edit-consent" value={field.value} onChange={field.onChange} />
                  )}
                />
              </div>
            </div>
          </FormSection>

          <FormSection title={t("reservation.section.notes")}>
            <StaffNoteField
              id="edit-commentary"
              maxLength={staffNoteMax}
              originalCommentary={reservation?.commentary}
              inputProps={register("commentary")}
            />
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

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting} className="sm:min-w-36">
              {isSubmitting ? t("common.saving") : t("common.save")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
