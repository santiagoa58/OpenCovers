import { useState } from "react";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PartyPlacement, ReservationsProposal } from "@/lib/assistant-api";
import { useTimeDisplay } from "@/lib/time-format";

/** A longer list starts with its first few, so the buttons of the card stay on a phone's screen. */
const SHOWN = 5;

type Row = Extract<ReservationsProposal, { ok: true }>["rows"][number];

/** One side of a party's change: when, how many, how long, where. What does not change is left out of the new side. */
function Side({ place, other, label }: { place: PartyPlacement; other?: PartyPlacement; label: string }) {
  const t = useT();
  const time = useTimeDisplay();
  const tables = place.tables.length ? place.tables.join(" + ") : t("assistant.card.noTable");
  const parts = [
    (!other || other.time !== place.time) && time(place.time),
    (!other || other.partySize !== place.partySize) && t("common.guests", { count: place.partySize }),
    other && other.stayMinutes !== place.stayMinutes && t("assistant.card.stay", { count: place.stayMinutes }),
    (!other || other.tables.join() !== place.tables.join()) && tables,
    other && place.area && other.area !== place.area && place.area,
  ].filter((part): part is string => typeof part === "string" && part.length > 0);
  return (
    <span className="min-w-0">
      <span className="sr-only">{label}: </span>
      {parts.join(" · ")}
    </span>
  );
}

function Place({ row }: { row: Row }) {
  const t = useT();
  return (
    <li className="py-1.5">
      <span className="block font-medium break-words">{row.guestName || t("assistant.value.unnamed")}</span>
      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        <Side place={row.before} label={t("assistant.card.placeNow")} />
        <ArrowRightIcon aria-hidden="true" className="size-3 shrink-0" />
        <span className="font-medium text-foreground">
          <Side place={row.after} other={row.before} label={t("assistant.card.placeThen")} />
        </span>
      </span>
    </li>
  );
}

/** Each party of a change of reservations, as it is and as it would be. */
export function PlacesDetails({ proposal }: { proposal: Extract<ReservationsProposal, { ok: true }> }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const { rows } = proposal;
  // One more line takes no more room than the button that would hide it.
  const long = rows.length > SHOWN + 1;
  return (
    <>
      <ul aria-label={t("assistant.card.places")} className="divide-y">
        {(long && !all ? rows.slice(0, SHOWN) : rows).map((row) => (
          <Place key={row.reservationId} row={row} />
        ))}
      </ul>
      {long && (
        <Button size="sm" variant="ghost" className="-ml-2 min-h-11 sm:min-h-8" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("assistant.card.showFewer") : t("assistant.card.showAll", { count: rows.length })}
        </Button>
      )}
    </>
  );
}
