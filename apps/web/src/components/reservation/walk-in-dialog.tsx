import { ArmchairIcon } from "lucide-react";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldMessage, FormSection, StickyFooter } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useT } from "@/i18n";
import type { TableJoin } from "@/lib/api";
import { RefusalAlert } from "./refusal-alert";
import { useWalkIn } from "./use-walk-in";
import { fixLabels } from "./walk-in-model";
import { WalkInGuest, WalkInTable } from "./walk-in-sections";

/**
 * A party that is at the door now. The one thing the host must say is how many; the table is the one they tapped
 * on the plan or, without one, a free table the engine picks. Name and contact are there for whoever wants them.
 *
 * A party that cannot be seated is told why inside the form, above its buttons, with the way out: any free table
 * instead of the one tapped, or the waitlist when the room is full.
 */
export function WalkInDialog({
  venueId,
  open,
  onOpenChange,
  tableId,
  tableName,
  joined,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tableId?: string;
  tableName?: string;
  /** The tapped table is one table with others now: the party takes them all, with the seats they have together. */
  joined?: TableJoin;
}) {
  const t = useT();
  const walkIn = useWalkIn({ venueId, open, onOpenChange, tableId, tableName, joined });
  const { form, table, partySize, partyError, tried } = walkIn;
  const { isSubmitting } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5"
        // Nothing is focused for the person on open: the first control is a date or a size, and a ring on it reads as a choice already made.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{table.tableName ? t("reservation.walkIn.titleAtTable", { table: table.tableName }) : t("reservation.walkIn.title")}</DialogTitle>
          <DialogDescription>
            {table.tableName
              ? t("reservation.walkIn.descriptionAtTable", { table: table.tableName })
              : t("reservation.walkIn.description")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={walkIn.submit} noValidate className="space-y-4">
          {/* Nothing opens without opening hours, a walk-in included: say so first, with the way to add them. */}
          {walkIn.noHours && <NoOpeningHours venueId={venueId} variant="inline" />}

          <FormSection title={t("reservation.partySize")}>
            <span ref={walkIn.partyRef} className="block">
              <PartySizeField
                id="walkin-party"
                label={t("reservation.partySize")}
                value={partySize}
                invalid={tried && Boolean(partyError)}
                onChange={walkIn.changeParty}
              />
            </span>
            {tried && partyError && <FieldMessage>{partyError}</FieldMessage>}
          </FormSection>

          <WalkInTable tableName={table.tableName} seats={table.seats} tight={walkIn.tight} partySize={partySize} />
          <WalkInGuest register={form.register} control={form.control} hasContact={Boolean(form.watch("contact")?.trim())} />
          {walkIn.refusal && <RefusalAlert refusal={walkIn.refusal} labels={fixLabels()} onFix={walkIn.fix} />}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={isSubmitting} pendingLabel={t("reservation.walkIn.seating")} disabled={walkIn.noHours} className="sm:min-w-36">
              <ArmchairIcon />
              {t("reservation.walkIn.seat")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
