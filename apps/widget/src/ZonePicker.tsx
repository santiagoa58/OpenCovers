import type { Translate } from "./messages";
import { chipClass } from "./ui-classes";

/** The public zones as chips to pick one from, with "any zone" first. */
export function ZonePicker(props: { t: Translate; name: string; zones: string[]; value: string; onChange(zone: string): void }) {
  const { t, name, zones, value, onChange } = props;
  const options = [{ value: "", label: t("zone.any") }, ...zones.map((zone) => ({ value: zone, label: zone }))];
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">{t("zone.label")}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value || "any"} className="relative">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer absolute inset-0 opacity-0"
            />
            <span className={`${chipClass} [overflow-wrap:anywhere]`}>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
