import { useId } from "react";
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
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupCard } from "@/components/ui/radio-group";
import { FieldMessage } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { useAddWaitlist, useAddWaitlistFields } from "./use-add-waitlist";
import { MAX_PARTY } from "./waitlist-add";

export function AddWaitlistDialog({
  venueId,
  open,
  onOpenChange,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  // Read whether or not it is open: the places to sit stay on the sheet while it slides away.
  const tables = useTables(venueId).data?.tables ?? [];
  const zones = [...new Set(tables.filter((table) => !table.layoutOnly).map((table) => table.zone).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const fields = useAddWaitlistFields(open);
  const { submit, submitting, failure } = useAddWaitlist(venueId, open, fields, () => onOpenChange(false));
  const { partySize, validParty } = fields;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("waitlist.add.title")}</DialogTitle>
          <DialogDescription>{t("waitlist.add.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          {/* The same control as a reservation and a walk-in: eight sizes one tap away, and "9+" for a bigger party. */}
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("waitlist.add.partySize")}</p>
            <PartySizeField id="wl-party" label={t("waitlist.add.partySize")} value={partySize} invalid={!validParty} describedBy={validParty ? undefined : "wl-party-error"} onChange={fields.setPartySize} />
            {!validParty && (
              <FieldMessage id="wl-party-error">{t("waitlist.add.partyRange", { max: MAX_PARTY })}</FieldMessage>
            )}
          </div>

          {zones.length > 1 && <ZonePicker zones={zones} value={fields.zone} onChange={fields.setZone} />}
          <GuestFields name={fields.name} onName={fields.setName} contact={fields.contact} onContact={fields.setContact} />

          {failure && <InlineAlert reveal>{failure}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={submitting} pendingLabel={t("waitlist.add.adding")}>
              {submitLabel(t, validParty, partySize)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function submitLabel(t: ReturnType<typeof useT>, validParty: boolean, partySize: number): string {
  return validParty ? t("waitlist.add.submit", { count: partySize }) : t("waitlist.add.submitPlain");
}

function ZonePicker({ zones, value, onChange }: { zones: string[]; value: string; onChange: (zone: string) => void }) {
  const t = useT();
  const id = useId();
  return (
    <div className="space-y-2">
      <p id={id} className="text-sm font-medium">{t("waitlist.add.zone")}</p>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={onChange}
        className="flex flex-wrap gap-1.5"
      >
        {["", ...zones].map((zone) => (
          <RadioGroupCard
            key={zone || "any"}
            value={zone}
            className="flex h-10 items-center justify-center rounded-full border bg-card px-3.5 text-sm font-medium select-none data-[state=unchecked]:hover:bg-accent data-[state=checked]:border-tint data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
          >
            {zone || t("waitlist.add.anyZone")}
          </RadioGroupCard>
        ))}
      </RadioGroup>
    </div>
  );
}

function GuestFields({
  name,
  onName,
  contact,
  onContact,
}: {
  name: string;
  onName: (name: string) => void;
  contact: string;
  onContact: (contact: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="wl-name">{t("waitlist.add.name")}</Label>
        <Input id="wl-name" name="name" autoComplete="off" placeholder={t("waitlist.add.namePlaceholder")} value={name} onChange={(e) => onName(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="wl-contact">{t("waitlist.add.contact")}</Label>
        <Input
          id="wl-contact"
          name="contact"
          autoComplete="off"
          spellCheck={false}
          inputMode="email"
          aria-describedby="wl-contact-hint"
          placeholder={t("waitlist.add.contactPlaceholder")}
          value={contact}
          onChange={(e) => onContact(e.target.value)}
        />
      </div>
      <p id="wl-contact-hint" className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
        {t("waitlist.add.contactHint")}
      </p>
    </div>
  );
}
