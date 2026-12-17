import { useId } from "react";
import { FieldMessage, FormSection, StickyFooter } from "@/components/form-parts";
import { TakesFocus } from "@/components/takes-focus";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { COMMENTARY_MAX } from "@/lib/api";
import type { NewParty } from "@/lib/seating-draft";
import { ArrivalField } from "./arrival-field";
import { PlanTablePicker } from "./plan-table-picker";
import { StayField } from "./stay-field";
import type { PlanState } from "./use-plan";
import { useNewParty, type NewPartyForm } from "./use-new-party";

type SectionProps = { id: string; form: NewPartyForm };

/** Who is coming, how many and when: what a party cannot be added without. */
function PartyBasics({ id, form, venueId, date }: SectionProps & { venueId: string; date: string }) {
  const t = useT();
  const { name, setName, partySize, setPartySize, validSize, time, setTime, tried } = form;
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-name`}>{t("reservation.guestName")}</Label>
        <Input id={`${id}-name`} name="name" autoComplete="off" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <span className="block text-sm leading-none font-medium">{t("seating.party.guests")}</span>
        <PartySizeField id={`${id}-guests`} label={t("seating.party.guests")} value={partySize} onChange={setPartySize} invalid={!validSize} describedBy={tried && !validSize ? `${id}-guests-error` : undefined} />
        {tried && !validSize && <FieldMessage id={`${id}-guests-error`}>{t("reservation.partySizeRequired")}</FieldMessage>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-time`}>{t("seating.party.time")}</Label>
        <ArrivalField id={`${id}-time`} label={t("seating.party.time")} venueId={venueId} date={date} value={time} onChange={setTime} invalid={tried && !time} describedBy={tried && !time ? `${id}-time-error` : undefined} />
        {tried && !time && <FieldMessage id={`${id}-time-error`}>{t("seating.addForm.time")}</FieldMessage>}
      </div>
    </>
  );
}

/** The table is optional: the party can be added without one. */
function TableChoice({ id, form, state, venueId, date }: SectionProps & { state: PlanState; venueId: string; date: string }) {
  const t = useT();
  const { picking, setPicking, setTried, time, draft, setTables } = form;
  return (
    <FormSection title={t("seating.party.table")} titleId={`${id}-table`} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
      {picking && time ? (
        <TakesFocus>
          <PlanTablePicker
            venueId={venueId}
            row={draft}
            rows={state.rows}
            nearby={state.nearby}
            date={date}
            tables={state.tables}
            turnTimes={state.turnTimes}
            labelledBy={`${id}-table`}
            onChange={setTables}
          />
        </TakesFocus>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setPicking(true);
            setTried(true);
          }}
        >
          {t("seating.addForm.pickTable")}
        </Button>
      )}
    </FormSection>
  );
}

/** How to reach the guest and a note for the staff, both optional. */
function GuestDetails({ id, form }: SectionProps) {
  const t = useT();
  const { contact, setContact, note, setNote } = form;
  return (
    <FormSection title={t("reservation.section.guest")} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-contact`}>{t("reservation.contact")}</Label>
        <Input id={`${id}-contact`} name="contact" autoComplete="off" spellCheck={false} maxLength={320} value={contact} onChange={(event) => setContact(event.target.value)} />
      </div>
      <StaffNoteField
        id={`${id}-note`}
        maxLength={COMMENTARY_MAX}
        inputProps={{
          value: note,
          onChange: (event) => setNote(event.target.value),
        }}
      />
    </FormSection>
  );
}

/** A party for the plan. It may be added without a table, or at one that is taken: the plan says so and offers a way out. */
export function AddPartyDialog({
  state,
  venueId,
  date,
  onAdd,
  onClose,
}: {
  state: PlanState;
  venueId: string;
  date: string;
  onAdd: (party: NewParty) => void;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const form = useNewParty(id, state, onAdd);
  const { stay, setStay, usual } = form;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("seating.add")}</DialogTitle>
          <DialogDescription>{t("seating.addForm.description")}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={form.submit} className="space-y-4">
          <PartyBasics id={id} form={form} venueId={venueId} date={date} />
          <FormSection title={t("seating.party.stay")}>
            <StayField value={stay ?? usual} usual={usual} onChange={(next) => setStay(next === usual ? null : next)} />
          </FormSection>
          <TableChoice id={id} form={form} state={state} venueId={venueId} date={date} />
          <GuestDetails id={id} form={form} />
          <StickyFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">{t("seating.addForm.submit")}</Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
