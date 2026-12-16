import { useId, useState } from "react";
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
import { bookingMinutes } from "@/lib/planning-conflicts";
import type { NewParty, PlanRow } from "@/lib/seating-draft";
import { ArrivalField } from "./arrival-field";
import { PlanTablePicker } from "./plan-table-picker";
import { StayField } from "./stay-field";
import type { PlanState } from "./use-plan";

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
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [time, setTime] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [stay, setStay] = useState<number | null>(null);
  const [tables, setTables] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState(false);
  const validSize = Number.isInteger(partySize) && partySize >= 1;
  const usual = bookingMinutes(state.turnTimes, validSize ? partySize : 1);
  const draft: PlanRow = {
    ref: id,
    stored: null,
    name,
    contact,
    note,
    time: time || "00:00",
    partySize: validSize ? partySize : 0,
    stay: stay ?? usual,
    tables,
    pinned: false,
    seated: false,
    changed: [],
    elsewhere: null,
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!time || !validSize) return;
    onAdd({
      clientId: crypto.randomUUID(),
      name: name.trim(),
      ...(contact.trim() ? { contact: contact.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      time,
      partySize,
      ...(stay === null ? {} : { stay }),
      tables,
      ...(tables.length ? { pinned: true as const } : {}),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("seating.add")}</DialogTitle>
          <DialogDescription>{t("seating.addForm.description")}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>{t("reservation.guestName")}</Label>
            <Input id={`${id}-name`} autoComplete="off" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <span className="block text-sm leading-none font-medium">{t("seating.party.guests")}</span>
            <PartySizeField id={`${id}-guests`} label={t("seating.party.guests")} value={partySize} onChange={setPartySize} invalid={!validSize} />
            {tried && !validSize && <FieldMessage>{t("reservation.partySizeRequired")}</FieldMessage>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-time`}>{t("seating.party.time")}</Label>
            <ArrivalField id={`${id}-time`} label={t("seating.party.time")} venueId={venueId} date={date} value={time} onChange={setTime} />
            {tried && !time && <FieldMessage>{t("seating.addForm.time")}</FieldMessage>}
          </div>
          <FormSection title={t("seating.party.stay")}>
            <StayField value={stay ?? usual} usual={usual} onChange={(next) => setStay(next === usual ? null : next)} />
          </FormSection>
          <FormSection
            title={t("seating.party.table")}
            titleId={`${id}-table`}
            aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}
          >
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
          <FormSection title={t("reservation.section.guest")} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-contact`}>{t("reservation.contact")}</Label>
              <Input id={`${id}-contact`} autoComplete="off" maxLength={320} value={contact} onChange={(event) => setContact(event.target.value)} />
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
