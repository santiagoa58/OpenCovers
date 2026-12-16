import { FieldMessage } from "@/components/form-parts";
import { useT } from "@/i18n";
import { WEEKDAYS } from "@/lib/weekdays";

/** The days of the week a service runs: one checkbox per day, drawn as a chip. */
export function ServiceDaysField({ days, error, onToggle }: { days: number[]; error: boolean; onToggle: (day: number, on: boolean) => void }) {
  const t = useT();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("setup.service.days")}</legend>
      <div className="flex flex-wrap gap-2">
        {WEEKDAYS.map((d) => (
          <label
            key={d.value}
            className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm has-[:checked]:bg-primary has-[:checked]:text-primary-foreground"
          >
            <input
              type="checkbox"
              className="sr-only"
              aria-label={d.long}
              checked={days.includes(d.value)}
              onChange={(e) => onToggle(d.value, e.target.checked)}
            />
            {d.short}
          </label>
        ))}
      </div>
      {error && <FieldMessage>{t("setup.service.daysRequired")}</FieldMessage>}
    </fieldset>
  );
}
