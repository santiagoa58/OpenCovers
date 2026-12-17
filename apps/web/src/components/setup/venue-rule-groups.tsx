import { useT } from "@/i18n";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Group } from "./form-parts";
import { OVERBOOKING_MAX, type RulesForm } from "./venue-rules";

/** A length of time in minutes: the unit sits inside the field, and a line under it says what the number does. */
function MinutesField({
  id,
  label,
  help,
  value,
  onChange,
  min,
  max,
  step,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative w-40 max-w-full">
        <Input
          id={id}
          name={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          className="pr-12 tabular-nums"
          aria-describedby={`${id}-help`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          {t("setup.venue.minutesUnit")}
        </span>
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">{help}</p>
    </div>
  );
}

interface GroupProps {
  form: RulesForm;
  change: (field: keyof RulesForm) => (value: string) => void;
  disabled: boolean;
}

/** How long a table is held, how far apart booking times are, and the limits around them. */
export function RulesGroup({ form, change, disabled }: GroupProps) {
  const t = useT();
  return (
    <Group id="settings-rules" title={t("setup.venue.rules")} description={t("setup.venue.rulesDescription")}>
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        <MinutesField
          id="seating-duration"
          disabled={disabled}
          label={t("setup.venue.seatingDuration")}
          help={t("setup.venue.seatingDurationHelp")}
          min={15}
          max={480}
          step={15}
          value={form.seatingMinutes}
          onChange={change("seatingMinutes")}
        />
        <MinutesField
          id="slot-interval"
          disabled={disabled}
          label={t("setup.venue.slotInterval")}
          help={t("setup.venue.slotIntervalHelp")}
          min={5}
          value={form.slotIntervalMinutes}
          onChange={change("slotIntervalMinutes")}
        />
        <MinutesField
          id="lead-time"
          disabled={disabled}
          label={t("setup.venue.leadTime")}
          help={t("setup.venue.leadTimeHelp")}
          min={0}
          value={form.leadTimeMinutes}
          onChange={change("leadTimeMinutes")}
        />
        <MinutesField
          id="last-seating"
          disabled={disabled}
          label={t("setup.venue.lastSeating")}
          help={t("setup.venue.lastSeatingHelp")}
          min={0}
          value={form.lastSeatingOffsetMinutes}
          onChange={change("lastSeatingOffsetMinutes")}
        />
      </div>
    </Group>
  );
}

export function OverbookingGroup({ form, change, disabled }: GroupProps) {
  const t = useT();
  return (
    <Group id="settings-overbooking" title={t("setup.venue.overbooking")} description={t("setup.venue.overbookingDescription")}>
      <div className="space-y-2">
        <Label htmlFor="overbooking-ceiling">{t("setup.venue.ceiling")}</Label>
        <Input
          id="overbooking-ceiling"
          name="overbookingCeiling"
          type="number"
          min={0}
          max={OVERBOOKING_MAX}
          step={1}
          className="w-40 max-w-full"
          disabled={disabled}
          value={form.overbookingCeiling}
          onChange={(e) => change("overbookingCeiling")(e.target.value)}
        />
        <p className="text-sm text-muted-foreground">{t("setup.venue.ceilingHelp")}</p>
      </div>
    </Group>
  );
}
