import { useRef, useState } from "react";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { dayWord, readableDate } from "./date-words";
import { MonthCalendar } from "./month-calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/** The days of a calendar to mark, and the way to hear which month it shows. */
export interface ReservedDays {
  /** The days that have reservations, in the month shown. */
  days: ReadonlySet<string>;
  /** The month on show ("2026-12"), so the days of that month can be read. */
  onMonth: (month: string) => void;
}

/**
 * A date as people say it, on top of the browser's own date input. The native input covers the whole control, so
 * a tap opens the system calendar, the keyboard still types a date, and a screen reader meets a real date field.
 */
export function DateField({
  id,
  value,
  onChange,
  label,
  disabled = false,
  reserved,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the field. */
  label: string;
  disabled?: boolean;
  /** With these, a tap opens a calendar that marks the days with reservations, in place of the browser's own. */
  reserved?: ReservedDays;
  className?: string;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const words = { today: t("common.today"), tomorrow: t("common.tomorrow"), yesterday: t("common.yesterday") };
  const text = readableDate(value, words);
  // In a narrow control (a small phone, or large text) "Today" alone is whole; "Today · T…" is not.
  const word = dayWord(value, words);
  return (
    <div
      data-slot="date-field"
      className={cn(
        "@container/date relative flex h-11 min-w-0 items-center gap-2 rounded-md border border-input bg-transparent px-3 text-base shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 sm:h-9 md:text-sm dark:bg-input/30",
        disabled && "opacity-50",
        className,
      )}
    >
      <CalendarIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground @max-[7rem]/date:hidden" />
      <span aria-hidden="true" className={cn("min-w-0 flex-1 truncate font-medium first-letter:uppercase", word && "@max-[12.5rem]/date:hidden")}>
        {text}
      </span>
      {word && (
        <span aria-hidden="true" data-date-short="" className="hidden min-w-0 flex-1 truncate font-medium first-letter:uppercase @max-[12.5rem]/date:block">
          {word}
        </span>
      )}
      {reserved ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              id={id}
              disabled={disabled}
              aria-label={label}
              className="absolute inset-0 size-full cursor-pointer rounded-md opacity-0 disabled:cursor-not-allowed"
            />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[19rem] max-w-[calc(100vw-1rem)]">
            <MonthCalendar
              value={value}
              marked={reserved.days}
              onMonth={reserved.onMonth}
              onSelect={(next) => {
                onChange(next);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : (
        <input
          ref={input}
          id={id}
          type="date"
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          onClick={() => {
            // Desktop browsers open the calendar only from their small icon; the whole control should open it.
            try {
              input.current?.showPicker?.();
            } catch {
              // Not allowed outside a user gesture, or not supported: the input still works by keyboard.
            }
          }}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      )}
    </div>
  );
}
