import { useRef } from "react";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";
import { currentLocale, useT } from "@/i18n";
import { shiftIso, todayIso } from "@/lib/date";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "Today · Tue, Dec 15", "Tomorrow · Wed, Dec 16" or "Fri, Nov 20" (with the year when it is not this one). */
export function readableDate(iso: string, words: { today: string; tomorrow: string; yesterday: string }): string {
  if (!ISO.test(iso)) return iso;
  const [year, month, day] = iso.split("-").map(Number);
  const today = todayIso();
  const short = new Intl.DateTimeFormat(currentLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(year === Number(today.slice(0, 4)) ? {} : { year: "numeric" }),
  }).format(new Date(year, month - 1, day));
  const word = iso === today ? words.today : iso === shiftIso(today, 1) ? words.tomorrow : iso === shiftIso(today, -1) ? words.yesterday : null;
  return word ? `${word} · ${short}` : short;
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
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the field. */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const text = readableDate(value, { today: t("common.today"), tomorrow: t("common.tomorrow"), yesterday: t("common.yesterday") });
  return (
    <div
      data-slot="date-field"
      className={cn(
        "relative flex h-11 min-w-0 items-center gap-2 rounded-md border border-input bg-transparent px-3 text-base shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 sm:h-9 md:text-sm dark:bg-input/30",
        disabled && "opacity-50",
        className,
      )}
    >
      <CalendarIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span aria-hidden="true" className="min-w-0 flex-1 truncate font-medium first-letter:uppercase">
        {text}
      </span>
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
    </div>
  );
}
