import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReservedDayField } from "@/components/reserved-day-field";
import { DateField } from "@/components/ui/date-field";
import { useT } from "@/i18n";
import { shiftIso, todayIso } from "@/lib/date";

/**
 * Previous day, the date as people say it ("Today · Tue, Dec 15"), next day, and a way back to today. "Today" is
 * the venue's day (`todayIso` follows the venue's time zone), so a phone in another zone names the same days.
 */
export function DayNav({
  date,
  onChange,
  showToday = true,
  venueId,
}: {
  date: string;
  onChange: (date: string) => void;
  showToday?: boolean;
  /** The restaurant, when it is known: the calendar then marks the days that have reservations. */
  venueId?: string;
}) {
  const t = useT();
  const today = todayIso();
  const field = {
    value: date,
    onChange,
    label: t("agenda.dayNav.date"),
    className: "flex-1 bg-card max-2xs:order-first max-2xs:col-span-2 sm:w-[13.5rem] sm:flex-none",
  };
  return (
    <>
      {/* With very large text the date takes the full width and the two arrows sit under it. */}
      <div className="flex w-full min-w-0 items-center gap-1 max-2xs:grid max-2xs:grid-cols-2 sm:w-auto">
        <Button
          variant="outline"
          size="icon"
          className="max-2xs:w-full"
          aria-label={t("agenda.dayNav.previous")}
          onClick={() => onChange(shiftIso(date, -1))}
        >
          <ChevronLeftIcon />
        </Button>
        {venueId ? <ReservedDayField venueId={venueId} {...field} /> : <DateField {...field} />}
        <Button
          variant="outline"
          size="icon"
          className="max-2xs:w-full"
          aria-label={t("agenda.dayNav.next")}
          onClick={() => onChange(shiftIso(date, 1))}
        >
          <ChevronRightIcon />
        </Button>
      </div>
      {showToday && date !== today && (
        <Button variant="ghost" onClick={() => onChange(today)}>
          {t("agenda.dayNav.today")}
        </Button>
      )}
    </>
  );
}
