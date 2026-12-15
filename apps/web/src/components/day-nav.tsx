import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { useT } from "@/i18n";
import { shiftIso, todayIso } from "@/lib/date";

/** Previous day, the date as people say it ("Today · Tue, Dec 15"), next day, and a way back to today. */
export function DayNav({ date, onChange, showToday = true }: { date: string; onChange: (date: string) => void; showToday?: boolean }) {
  const t = useT();
  const today = todayIso();
  return (
    <>
      <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto">
        <Button
          variant="outline"
          size="icon"
          aria-label={t("agenda.dayNav.previous")}
          onClick={() => onChange(shiftIso(date, -1))}
        >
          <ChevronLeftIcon />
        </Button>
        <DateField
          value={date}
          onChange={onChange}
          label={t("agenda.dayNav.date")}
          className="flex-1 bg-card sm:w-[13.5rem] sm:flex-none"
        />
        <Button
          variant="outline"
          size="icon"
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
