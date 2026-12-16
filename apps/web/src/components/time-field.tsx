import { ClockIcon } from "lucide-react";
import { cn } from "cn";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import { formatClockTime } from "@/lib/time-format";
import { useUiStore } from "@/stores/ui-store";

/** A named run of times, such as one service. `note` follows a time in the list ("full"). */
export interface TimeOptionGroup {
  label?: string;
  times: { value: string; note?: string }[];
}

interface TimeFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  className?: string;
  /**
   * The times to choose from, as one list: a venue that books in slots picks a slot, not an hour and a minute.
   * Without `options` or `step` the field keeps its free hour and minute.
   */
  options?: TimeOptionGroup[];
  /** Minutes between the times of the list, across the whole day, when there are no `options`. */
  step?: number;
}

/** Every `step` minutes of the day, as one group. */
export function everyMinutes(step: number): TimeOptionGroup[] {
  const size = Math.max(1, Math.floor(step));
  const times: { value: string }[] = [];
  for (let minute = 0; minute < 24 * 60; minute += size) {
    times.push({ value: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}` });
  }
  return [{ times }];
}

const MINUTES = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0"));
const HOURS_24 = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const HOURS_12 = Array.from({ length: 12 }, (_, hour) => String(hour + 1));

/** Browser-independent time control. Only HH:mm values reach state and the API. */
export function TimeField({ id, label, value, onChange, onBlur, disabled, className, options, step }: TimeFieldProps) {
  const t = useT();
  const format = useUiStore((state) => state.timeFormat);
  const valid = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
  const groups = options ?? (step ? everyMinutes(step) : null);
  if (groups) {
    // A time outside the list (a walk-in at 12:32, a booking made before the slots changed) stays choosable.
    const listed = groups.some((group) => group.times.some((time) => time.value === value));
    const text = (time: { value: string; note?: string }) =>
      time.note ? `${formatClockTime(time.value, format)} · ${time.note}` : formatClockTime(time.value, format);
    return (
      <div
        data-slot="time-field"
        className={cn(
          "flex h-11 w-full min-w-0 items-center rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 has-[select:disabled]:opacity-50 sm:h-9 dark:bg-input/30",
          className,
        )}
      >
        <NativeSelect
          variant="bare"
          leading={<ClockIcon />}
          className="font-medium tabular-nums"
          id={id}
          aria-label={label}
          value={valid ? value : ""}
          disabled={disabled}
          onBlur={onBlur}
          onChange={(event) => event.target.value && onChange(event.target.value)}
        >
          {!valid && <option value="">--:--</option>}
          {valid && !listed && <option value={value}>{formatClockTime(value, format)}</option>}
          {groups.map((group, index) =>
            group.label ? (
              <optgroup key={group.label} label={group.label}>
                {group.times.map((time) => <option key={time.value} value={time.value}>{text(time)}</option>)}
              </optgroup>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: an unnamed group has nothing else to be told apart by, and the list is not reordered.
              group.times.map((time) => <option key={`${index}-${time.value}`} value={time.value}>{text(time)}</option>)
            ),
          )}
        </NativeSelect>
      </div>
    );
  }
  const [hours, minutes] = valid ? value.split(":").map(Number) : [0, 0];
  const period = hours >= 12 ? "PM" : "AM";
  const hour = valid ? (format === "12h" ? String(hours % 12 || 12) : String(hours).padStart(2, "0")) : "";
  const minute = valid ? String(minutes).padStart(2, "0") : "";

  function change(nextHour: string, nextMinute: string, nextPeriod: string) {
    if (!nextHour || !nextMinute) return;
    const next24 = format === "12h"
      ? (Number(nextHour) % 12) + (nextPeriod === "PM" ? 12 : 0)
      : Number(nextHour);
    onChange(`${String(next24).padStart(2, "0")}:${nextMinute}`);
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: the parts of one time, shown as one inline field; a fieldset does not lay out that way in every browser
    <div
      role="group"
      aria-label={label}
      className={cn(
        // One box for the parts of a time. Each part lights up on its own when the keyboard is on it.
        "flex h-11 w-fit max-w-full items-center rounded-md border border-input bg-background p-0.5 tabular-nums shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 has-[select:disabled]:opacity-50 sm:h-9 [&_select]:rounded-sm [&_select:focus-visible]:bg-accent",
        className,
      )}
    >
      <NativeSelect
        variant="bare"
        size="sm"
        className="w-auto"
        id={id}
        aria-label={`${label} ${t("dates.time.hour")}`}
        value={hour}
        disabled={disabled}
        onBlur={onBlur}
        onChange={(e) => change(e.target.value, minute || "00", period)}
      >
        {!valid && <option value="">--</option>}
        {(format === "12h" ? HOURS_12 : HOURS_24).map((h) => <option key={h} value={h}>{h}</option>)}
      </NativeSelect>
      <span aria-hidden="true" className="px-0.5 text-muted-foreground">:</span>
      <NativeSelect
        variant="bare"
        size="sm"
        className="w-auto"
        aria-label={`${label} ${t("dates.time.minute")}`}
        value={minute}
        disabled={disabled}
        onBlur={onBlur}
        onChange={(e) => change(hour || (format === "12h" ? "12" : "00"), e.target.value, period)}
      >
        {!valid && <option value="">--</option>}
        {MINUTES.map((m) => <option key={m} value={m}>{m}</option>)}
      </NativeSelect>
      {format === "12h" && (
        <>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />
          <NativeSelect
            variant="bare"
            size="sm"
            className="w-auto"
            aria-label={`${label} ${t("dates.time.period")}`}
            value={period}
            disabled={disabled}
            onBlur={onBlur}
            onChange={(e) => change(hour || "12", minute || "00", e.target.value)}
          >
            <option value="AM">AM</option>
            <option value="PM">PM</option>
          </NativeSelect>
        </>
      )}
    </div>
  );
}
