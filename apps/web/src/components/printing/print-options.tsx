import { useId } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { TimeField } from "@/components/time-field";
import { useT } from "@/i18n";
import { SCOPES, SCOPE_LABEL, type PrintScope } from "./print-model";

export function ScopePicker({ scope, onChange }: { scope: PrintScope; onChange: (scope: PrintScope) => void }) {
  const t = useT();
  return (
    <fieldset className="space-y-2" aria-label={t("preshift.print.scope")}>
      <legend className="text-sm font-medium">{t("preshift.print.scope")}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {SCOPES.map((option) => (
          <label key={option} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm has-[:checked]:border-tint has-[:checked]:bg-accent">
            <input
              type="radio"
              name="reservation-print-scope"
              checked={scope === option}
              onChange={() => onChange(option)}
              className="accent-primary"
            />
            {t(SCOPE_LABEL[option])}
          </label>
        ))}
      </div>
    </fieldset>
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
  return (
    <div className="space-y-2 text-sm">
      {showInactive && (
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={includeInactive} onChange={(e) => onInactiveChange(e.target.checked)} className="size-4 accent-primary" />
          {t("preshift.print.includeInactive")}
        </label>
      )}
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" checked={includeNotes} onChange={(e) => onNotesChange(e.target.checked)} className="size-4 accent-primary" />
        {t("preshift.print.includeNotes")}
      </label>
    </div>
  );
}
