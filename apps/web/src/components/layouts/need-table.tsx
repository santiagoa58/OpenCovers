import { SearchIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { InlineAlert } from "@/components/inline-alert";
import { openPlan } from "@/components/seating-plan/plan-entry";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { shortDate } from "@/lib/layout-words";
import { useTimeDisplay } from "@/lib/time-format";

type Days = Layouts["needTable"];
const countOf = (days: Days) => days.reduce((sum, day) => sum + day.parties.length, 0);

/** Who a change of the layout leaves without a table, by day. */
export function NeedTableList({ days, hint, className }: { days: Days; hint: string; className?: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <InlineAlert tone="warning" title={t("layouts.need", { count: countOf(days) })} className={className}>
      <p>{hint}</p>
      <div className="mt-2 max-h-48 space-y-2 overflow-y-auto">
        {days.map(({ date, parties }) => (
          <section key={date}>
            <h3 className="font-semibold">{shortDate(date)}</h3>
            <ul>
              {parties.map((party) => (
                <li key={party.id} className="tabular-nums">
                  {t("layouts.use.party", {
                    time: displayTime(party.time),
                    name: party.guestName || t("agenda.rowGuestless"),
                    guests: t("common.guests", { count: party.partySize }),
                  })}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </InlineAlert>
  );
}

/**
 * Said while booked parties hold tables that the layout does not offer, with the way to settle it: the seating plan of
 * the day on screen, or of the first day concerned.
 */
export function NeedTableNotice({ days, date }: { days: Days; date?: string }) {
  const t = useT();
  const readOnly = useNavigation()?.role === "read";
  if (days.length === 0) return null;
  const target = days.find((day) => day.date === date) ?? days[0];
  const onlyToday = days.length === 1 && days[0].date === todayIso();
  return (
    <InlineAlert
      quiet
      tone="warning"
      data-testid="need-table"
      className="items-center max-sm:flex-wrap"
      title={t("layouts.need", { count: countOf(days) })}
      action={
        readOnly ? undefined : (
          <Button size="sm" onClick={() => openPlan(target.date)}>
            <SearchIcon aria-hidden="true" />
            {t("layouts.need.find")}
          </Button>
        )
      }
    >
      {!onlyToday && days.map((day) => t("layouts.need.on", { date: shortDate(day.date), count: day.parties.length })).join(" · ")}
    </InlineAlert>
  );
}
