import { FieldMessage } from "@/components/form-parts";
import { CheckboxCard } from "@/components/ui/checkbox";
import { useT } from "@/i18n";
import { WEEKDAYS } from "@/lib/weekdays";

/** The days of the week a service runs: one checkbox per day, drawn as a chip (Radix's checkbox, through `ui/checkbox`). */
export function ServiceDaysField({ days, error, onToggle }: { days: number[]; error: boolean; onToggle: (day: number, on: boolean) => void }) {
  const t = useT();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("setup.service.days")}</legend>
      <div className="flex flex-wrap gap-2">
        {WEEKDAYS.map((d) => (
          <CheckboxCard
            key={d.value}
            aria-label={d.long}
            checked={days.includes(d.value)}
            onCheckedChange={(on) => onToggle(d.value, on === true)}
            className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
          >
            {d.short}
          </CheckboxCard>
        ))}
      </div>
      {error && <FieldMessage>{t("setup.service.daysRequired")}</FieldMessage>}
    </fieldset>
  );
}
