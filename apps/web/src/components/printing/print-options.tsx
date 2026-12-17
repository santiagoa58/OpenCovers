import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { TimeField } from "@/components/time-field";
import { useT } from "@/i18n";
import { SCOPES, SCOPE_LABEL, type PrintScope } from "./print-model";

export function ScopePicker({ scope, onChange }: { scope: PrintScope; onChange: (scope: PrintScope) => void }) {
  const t = useT();
  const id = useId();
  return (
    <div className="space-y-2">
      <p id={id} className="text-sm font-medium">{t("preshift.print.scope")}</p>
      <RadioGroup
        aria-labelledby={id}
        value={scope}
        onValueChange={(next) => {
          const chosen = SCOPES.find((option) => option === next);
          if (chosen) onChange(chosen);
        }}
        className="grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {SCOPES.map((option) => (
          <label key={option} htmlFor={`${id}-${option}`} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm has-data-[state=checked]:border-tint has-data-[state=checked]:bg-accent">
            <RadioGroupItem id={`${id}-${option}`} value={option} />
            {t(SCOPE_LABEL[option])}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

export function ServicePicker({ services, value, onChange }: { services: string[]; value: string; onChange: (service: string) => void }) {
  const t = useT();
  const id = useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{t("preshift.print.serviceLabel")}</span>
      <NativeSelect id={id} aria-label={t("preshift.print.serviceLabel")} value={value} onChange={(event) => onChange(event.target.value)}>
        {services.map((name) => <option key={name} value={name}>{name || t("agenda.service")}</option>)}
      </NativeSelect>
    </label>
  );
}

export function TimePicker({ value, onChange }: { value: string; onChange: (time: string) => void }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{t("preshift.print.timeLabel")}</p>
      <TimeField label={t("preshift.print.timeLabel")} value={value} onChange={onChange} />
    </div>
  );
}

export function PrintToggles({
  showInactive,
  includeInactive,
  onInactiveChange,
  includeNotes,
  onNotesChange,
}: {
  /** The list at one time has no cancelled bookings to bring back. */
  showInactive: boolean;
  includeInactive: boolean;
  onInactiveChange: (on: boolean) => void;
  includeNotes: boolean;
  onNotesChange: (on: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  return (
    <div className="space-y-2 text-sm">
      {showInactive && (
        <label htmlFor={`${id}-inactive`} className="flex cursor-pointer items-center gap-2">
          <Checkbox id={`${id}-inactive`} checked={includeInactive} onCheckedChange={(on) => onInactiveChange(on === true)} />
          {t("preshift.print.includeInactive")}
        </label>
      )}
      <label htmlFor={`${id}-notes`} className="flex cursor-pointer items-center gap-2">
        <Checkbox id={`${id}-notes`} checked={includeNotes} onCheckedChange={(on) => onNotesChange(on === true)} />
        {t("preshift.print.includeNotes")}
      </label>
    </div>
  );
}
