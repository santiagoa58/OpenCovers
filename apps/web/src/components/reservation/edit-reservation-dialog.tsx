import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StickyFooter } from "@/components/form-parts";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { GuestSection, NotesSection, WhenSection } from "./edit-reservation-sections";
import { useEditReservation } from "./use-edit-reservation";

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
  const { data: config } = useVenueConfig(venueId);
  const { form, submit, staffNoteMax } = useEditReservation(venueId, reservation, () => onOpenChange(false));
  const { control, register, formState: { errors, isSubmitting } } = form;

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

        <form onSubmit={submit} noValidate className="space-y-4">
          <WhenSection control={control} errors={errors} locked={reservation?.status === "attended"} slotMinutes={config?.slotIntervalMinutes || 15} />
          <GuestSection control={control} register={register} />
          <NotesSection control={control} register={register} maxLength={staffNoteMax} originalCommentary={reservation?.commentary} />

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
