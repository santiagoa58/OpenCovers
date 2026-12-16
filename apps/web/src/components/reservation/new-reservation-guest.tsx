import { NotebookPenIcon } from "lucide-react";
import { FormSection } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { useT } from "@/i18n";
import { COMMENTARY_MAX } from "@/lib/api";
import type { NewReservation } from "./use-new-reservation";

/** Name, contact and a note for the staff, none of them required. */
export function GuestSection({ booking }: { booking: NewReservation }) {
  const t = useT();
  const { draft } = booking;
  const { register, setFocus } = draft.form;
  return (
    <FormSection title={t("reservation.section.guest")} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="guest-name">{t("reservation.guestName")}</Label>
          <Input id="guest-name" autoComplete="off" placeholder={t("reservation.guestNamePlaceholder")} {...register("name")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="guest-contact">{t("reservation.contact")}</Label>
          <Input
            id="guest-contact"
            autoComplete="off"
            placeholder={t("reservation.contactPlaceholder")}
            {...register("contact")}
          />
        </div>
      </div>
      {draft.noteOpen ? (
        <StaffNoteField id="reservation-commentary" maxLength={COMMENTARY_MAX} inputProps={register("commentary")} />
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2"
          onClick={() => {
            draft.setNoteOpen(true);
            // After the field is on the page.
            setTimeout(() => setFocus("commentary"), 0);
          }}
        >
          <NotebookPenIcon />
          {t("reservation.addNote")}
        </Button>
      )}
    </FormSection>
  );
}
