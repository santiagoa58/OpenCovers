import { cn } from "cn";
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
import { FieldMessage } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { useAddWaitlist, useAddWaitlistFields } from "./use-add-waitlist";
import { CHIP, MAX_PARTY } from "./waitlist-add";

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
  const tables = useTables(open ? venueId : null).data?.tables ?? [];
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
            <PartySizeField id="wl-party" label={t("waitlist.add.partySize")} value={partySize} invalid={!validParty} onChange={fields.setPartySize} />
            {!validParty && (
              <FieldMessage>{t("waitlist.add.partyRange", { max: MAX_PARTY })}</FieldMessage>
            )}
          </div>

          {zones.length > 1 && <ZonePicker zones={zones} value={fields.zone} onChange={fields.setZone} />}
          <GuestFields name={fields.name} onName={fields.setName} contact={fields.contact} onContact={fields.setContact} />

          {failure && <InlineAlert reveal>{failure}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting || !validParty}>
              {submitLabel(t, submitting, validParty, partySize)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function submitLabel(t: ReturnType<typeof useT>, submitting: boolean, validParty: boolean, partySize: number): string {
  if (submitting) return t("waitlist.add.adding");
  return validParty ? t("waitlist.add.submit", { count: partySize }) : t("waitlist.add.submitPlain");
}

function ZonePicker({ zones, value, onChange }: { zones: string[]; value: string; onChange: (zone: string) => void }) {
  const t = useT();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("waitlist.add.zone")}</legend>
      <div className="flex flex-wrap gap-1.5">
        {["", ...zones].map((zone) => (
          <label key={zone || "any"} className="relative">
            <input type="radio" name="wl-zone" className="peer sr-only" checked={value === zone} onChange={() => onChange(zone)} />
            <span className={cn(CHIP, "h-10 rounded-full px-3.5 text-sm")}>{zone || t("waitlist.add.anyZone")}</span>
          </label>
        ))}
      </div>
    </fieldset>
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
        <Input id="wl-name" autoComplete="off" placeholder={t("waitlist.add.namePlaceholder")} value={name} onChange={(e) => onName(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="wl-contact">{t("waitlist.add.contact")}</Label>
        <Input
          id="wl-contact"
          autoComplete="off"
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
