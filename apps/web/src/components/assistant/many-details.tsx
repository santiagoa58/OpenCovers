import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { LoaderCircleIcon } from "lucide-react";
import { StatusBadge } from "@/components/agenda/status-badge";
import { FieldMessage } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useT } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import { changeKind, reservationIdsOf, shortDate, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/** Every reservation of a bulk change as it is now, the earliest first, read from the staff API and not from the chat. */
export function useManyReservations(call: ToolCall) {
  const { venueId } = useAssistantSession();
  const results = useQueries({
    queries: (call.name === "changeManyReservations" ? reservationIdsOf(call) : []).map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
    })),
  });
  const reservations = results
    .map((result) => result.data)
    .filter((row): row is Reservation => row !== undefined)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || (a.guest.name ?? "").localeCompare(b.guest.name ?? ""));
  return {
    reservations,
    loading: results.some((result) => !result.data && result.isFetching),
    missing: results.filter((result) => result.isError && !result.data).length,
    error: results.find((result) => result.isError && !result.data)?.error,
    again: () => {
      for (const result of results) if (!result.data) void result.refetch();
    },
  };
}

/** A longer list starts with its first few, so the buttons of the card stay on a phone's screen. */
const SHOWN = 5;

/** The list of what one approval would change. The card's title counts all of it, and one button shows the rest. */
export function ManyDetails({ call, many }: { call: ToolCall; many: ReturnType<typeof useManyReservations> }) {
  const t = useT();
  const time = useTimeDisplay();
  const { venueId, today } = useAssistantSession();
  const cancels = changeKind(call) === "cancelMany";
  const emails = useVenueConfig(cancels ? venueId : null).data?.notificationsEnabled === true;
  const { reservations, missing } = many;
  const [all, setAll] = useState(false);
  // One more line takes no more room than the button that would hide it.
  const long = reservations.length > SHOWN + 1;

  if (many.loading) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground">
        <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
        {t("assistant.card.loadingMany")}
      </p>
    );
  }
  return (
    <>
      {reservations.length > 0 && (
        <ul
          aria-label={t("assistant.card.list")}
          className="divide-y"
        >
          {(long && !all ? reservations.slice(0, SHOWN) : reservations).map((row) => (
            <li key={row.id} className="flex items-start gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block font-medium break-words">{row.guest.name || t("assistant.value.unnamed")}</span>
                <span className="block text-xs text-muted-foreground">
                  {[row.date === today ? t("common.today") : shortDate(row.date), time(row.time), t("common.guests", { count: row.partySize })].join(
                    " · ",
                  )}
                </span>
              </span>
              {row.status !== "booked" && <StatusBadge status={row.status} />}
            </li>
          ))}
        </ul>
      )}
      {long && (
        <Button size="sm" variant="ghost" className="-ml-2 min-h-11 sm:min-h-8" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("assistant.card.showFewer") : t("assistant.card.showAll", { count: reservations.length })}
        </Button>
      )}
      {missing > 0 && (
        <>
          <FieldMessage className="mt-2">
            {reservations.length === 0 ? errorMessage(many.error, t("assistant.card.loadManyFailed")) : t("assistant.card.missing", { count: missing })}
          </FieldMessage>
          <Button size="sm" variant="outline" className="mt-2" onClick={many.again}>
            {t("common.tryAgain")}
          </Button>
        </>
      )}
      {cancels && emails && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.cancelEmails")}</p>}
    </>
  );
}
