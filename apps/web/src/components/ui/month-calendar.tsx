import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { currentLocale, useT } from "@/i18n";
import { parseIso, toIsoDate, todayIso } from "@/lib/date";
import { weekdayName } from "@/lib/weekdays";

const monthOf = (iso: string) => iso.slice(0, 7);

/** "2026-12" moved by `by` months. */
function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split("-").map(Number);
  return toIsoDate(new Date(year, number - 1 + by, 1)).slice(0, 7);
}

/** The places to draw for a month: empty ones up to its first weekday (the week starts on Monday), then each day. */
function cells(month: string): { key: string; iso: string | null }[] {
  const [year, number] = month.split("-").map(Number);
  const first = new Date(year, number - 1, 1);
  const blanks = (first.getDay() + 6) % 7;
  const length = new Date(year, number, 0).getDate();
  return [
    ...Array.from({ length: blanks }, (_, index) => ({ key: `blank-${index}`, iso: null })),
    ...Array.from({ length }, (_, index) => {
      const iso = `${month}-${String(index + 1).padStart(2, "0")}`;
      return { key: iso, iso };
    }),
  ];
}

const dayName = (iso: string) =>
  new Intl.DateTimeFormat(currentLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(parseIso(iso));

/**
 * A month to pick a day from. The days in `marked` carry a dot under the number, and their name says they have
 * reservations. `onMonth` is told which month is on show ("2026-12"), so whoever knows the marks can fetch them.
 */
export function MonthCalendar({
  value,
  onSelect,
  marked,
  onMonth,
}: {
  value: string;
  onSelect: (iso: string) => void;
  marked: ReadonlySet<string>;
  onMonth: (month: string) => void;
}) {
  const t = useT();
  const [month, setMonth] = useState(monthOf(value));
  useEffect(() => {
    onMonth(month);
  }, [month, onMonth]);
  const today = todayIso();
  const title = new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric" }).format(parseIso(`${month}-01`));
  return (
    <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0">
      <legend className="sr-only">{t("plans.calendar.pick")}</legend>
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="icon" aria-label={t("plans.calendar.previous")} onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeftIcon />
        </Button>
        <p aria-live="polite" className="text-sm font-semibold first-letter:uppercase">
          {title}
        </p>
        <Button variant="ghost" size="icon" aria-label={t("plans.calendar.next")} onClick={() => setMonth(shiftMonth(month, 1))}>
          <ChevronRightIcon />
        </Button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs text-muted-foreground" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
          <span key={day} className="py-1">
            {weekdayName(day)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {cells(month).map(({ key, iso }) => {
          if (!iso) return <span key={key} />;
          const reserved = marked.has(iso);
          const selected = iso === value;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(iso)}
              aria-pressed={selected}
              aria-current={iso === today ? "date" : undefined}
              aria-label={reserved ? t("plans.calendar.withReservations", { date: dayName(iso) }) : dayName(iso)}
              className={cn(
                "relative flex h-11 w-full flex-col items-center justify-center gap-0.5 rounded-md text-sm tabular-nums outline-none press hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-10",
                iso === today && "font-semibold text-primary",
                selected && "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
              )}
            >
              <span aria-hidden="true">{Number(iso.slice(8))}</span>
              <span aria-hidden="true" className={cn("size-1 rounded-full", reserved && (selected ? "bg-primary-foreground" : "bg-primary"))} />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
