import { type ReactNode, useState } from "react";
import { ClockIcon } from "lucide-react";
import { cn } from "cn";
import { aroundHours, everyMinutes, type HoursWindow, type TimeOptionGroup } from "@/components/time-field-options";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import { formatClockTime } from "@/lib/time-format";
import { useUiStore } from "@/stores/ui-store";

interface TimeFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  /** The time is wrong: the field is marked, and `describedBy` names the message that says why. */
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  /**
   * The times to choose from, as one list: a venue that books in slots picks a slot, not an hour and a minute.
   * Without `options` or `step` the field keeps its free hour and minute.
   */
  options?: TimeOptionGroup[];
  /** Minutes between the times of the list, across the whole day, when there are no `options`. */
  step?: number;
  /**
   * The day's opening hours: with `step`, the list keeps to the hours around them, and its last choice opens the
   * whole day, so any time is still a tap away.
   */
  hours?: HoursWindow[];
}

type PartsProps = Omit<TimeFieldProps, "options" | "step" | "hours">;

/** The value of the last choice of a shortened list, which opens the whole day. */
const WHOLE_DAY = "whole-day";
type TimeFormat = "12h" | "24h";

const MINUTES = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0"));
const HOURS_24 = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const HOURS_12 = Array.from({ length: 12 }, (_, hour) => String(hour + 1));

function isTime(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

/** Browser-independent time control. Only HH:mm values reach state and the API. */
export function TimeField({ options, step, hours, ...field }: TimeFieldProps) {
  const [wholeDay, setWholeDay] = useState(false);
  const around = !options && step && hours && !wholeDay ? aroundHours(step, hours) : [];
  if (around.length !== 0) return <TimeList {...field} groups={around} onWholeDay={() => setWholeDay(true)} />;
  const groups = options ?? (step ? everyMinutes(step) : null);
  if (groups) return <TimeList {...field} groups={groups} />;
  return <TimeParts {...field} />;
}

/** One list of the times to choose from. */
function TimeList({
  id, label, value, onChange, onBlur, disabled, invalid, describedBy, className, groups, onWholeDay,
}: PartsProps & { groups: TimeOptionGroup[]; onWholeDay?: () => void }) {
  const t = useT();
  const format = useUiStore((state) => state.timeFormat);
  const valid = isTime(value);
  // A time outside the list (a walk-in at 12:32, a booking made before the slots changed) stays choosable.
  const listed = groups.some((group) => group.times.some((time) => time.value === value));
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
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={valid ? value : ""}
        disabled={disabled}
        onBlur={onBlur}
        onChange={(event) => {
          const next = event.target.value;
          if (next === WHOLE_DAY) onWholeDay?.();
          else if (next) onChange(next);
        }}
      >
        {!valid && <option value="">--:--</option>}
        {valid && !listed && <option value={value}>{formatClockTime(value, format)}</option>}
        {groups.map((group) => <TimeGroupOptions key={groupKey(group)} group={group} format={format} />)}
        {onWholeDay && <option value={WHOLE_DAY}>{t("dates.time.wholeDay")}</option>}
      </NativeSelect>
    </div>
  );
}

/** A group is told apart by its name, or by its times when it has none. */
function groupKey(group: TimeOptionGroup): string {
  return group.label ? `label:${group.label}` : `times:${group.times.map((time) => time.value).join(",")}`;
}

/** The options of one group: under its name when it has one, straight in the list when not. */
function TimeGroupOptions({ group, format }: { group: TimeOptionGroup; format: TimeFormat }) {
  const options = group.times.map((time) => (
    <option key={time.value} value={time.value}>
      {time.note ? `${formatClockTime(time.value, format)} · ${time.note}` : formatClockTime(time.value, format)}
    </option>
  ));
  return group.label ? <optgroup label={group.label}>{options}</optgroup> : options;
}

/** The hour as the field shows it: 1 to 12 on a 12-hour clock, 00 to 23 on a 24-hour one. */
function shownHour(hours: number, format: TimeFormat): string {
  if (format === "12h") return String(hours % 12 || 12);
  return String(hours).padStart(2, "0");
}

/** A free hour and minute (and AM or PM on a 12-hour clock), each its own list. */
function TimeParts({ id, label, value, onChange, onBlur, disabled, invalid, describedBy, className }: PartsProps) {
  const t = useT();
  const format = useUiStore((state) => state.timeFormat);
  const valid = isTime(value);
  const [hours, minutes] = valid ? value.split(":").map(Number) : [0, 0];
  const period = hours >= 12 ? "PM" : "AM";
  const hour = valid ? shownHour(hours, format) : "";
  const minute = valid ? String(minutes).padStart(2, "0") : "";

  function change(nextHour: string, nextMinute: string, nextPeriod: string) {
    if (!nextHour || !nextMinute) return;
    const next24 = format === "12h"
      ? (Number(nextHour) % 12) + (nextPeriod === "PM" ? 12 : 0)
      : Number(nextHour);
    onChange(`${String(next24).padStart(2, "0")}:${nextMinute}`);
  }

  return (
    <fieldset
      aria-label={label}
      className={cn(
        // One box for the parts of a time. Each part lights up on its own when the keyboard is on it.
        "flex h-11 w-fit max-w-full items-center rounded-md border border-input bg-background p-0.5 tabular-nums shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 has-[select:disabled]:opacity-50 sm:h-9 [&_select]:rounded-sm [&_select:focus-visible]:bg-accent",
        className,
      )}
    >
      <TimePart id={id} label={`${label} ${t("dates.time.hour")}`} value={hour} disabled={disabled} invalid={invalid} describedBy={describedBy} onBlur={onBlur} onChange={(next) => change(next, minute || "00", period)}>
        {!valid && <option value="">--</option>}
        {(format === "12h" ? HOURS_12 : HOURS_24).map((h) => <option key={h} value={h}>{h}</option>)}
      </TimePart>
      <span aria-hidden="true" className="px-0.5 text-muted-foreground">:</span>
      <TimePart label={`${label} ${t("dates.time.minute")}`} value={minute} disabled={disabled} onBlur={onBlur} onChange={(next) => change(hour || (format === "12h" ? "12" : "00"), next, period)}>
        {!valid && <option value="">--</option>}
        {MINUTES.map((m) => <option key={m} value={m}>{m}</option>)}
      </TimePart>
      {format === "12h" && (
        <>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />
          <TimePart label={`${label} ${t("dates.time.period")}`} value={period} disabled={disabled} onBlur={onBlur} onChange={(next) => change(hour || "12", minute || "00", next)}>
            <option value="AM">AM</option>
            <option value="PM">PM</option>
          </TimePart>
        </>
      )}
    </fieldset>
  );
}

/** One part of a free time: the hour, the minute or AM or PM. */
function TimePart({
  id,
  label,
  value,
  disabled,
  invalid,
  describedBy,
  onBlur,
  onChange,
  children,
}: {
  id?: string;
  label: string;
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <NativeSelect
      variant="bare"
      size="sm"
      className="w-auto"
      id={id}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={value}
      disabled={disabled}
      onBlur={onBlur}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </NativeSelect>
  );
}
