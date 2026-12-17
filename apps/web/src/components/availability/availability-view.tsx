import { useState } from "react";
import { ChevronLeftIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { viewLabel, type ViewId } from "@/components/layout/nav-items";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useUrlDate, useUrlParam, useUrlPartySize } from "@/lib/url-state";
import { AvailabilityControls } from "./availability-controls";
import { AvailabilityDay } from "./availability-day";

/** The screens the free times can be opened from, and so gone back to. */
const ORIGINS: ViewId[] = ["floor", "agenda", "waitlist", "setup", "team"];

/** The way back to the screen the free times were opened from, and the page title. */
function AvailabilityHeader({ partySize }: { partySize: number }) {
  const t = useT();
  const nav = useNavigation();
  const from = useUrlParam("from");
  const origin = ORIGINS.find((view) => view === from) ?? "floor";
  return (
    <div className="space-y-1">
      {nav && (
        <Button variant="ghost" size="sm" className="-ml-2.5 min-h-11 text-muted-foreground sm:min-h-0" onClick={() => nav.goTo(origin)}>
          <ChevronLeftIcon aria-hidden="true" />
          <span className="sr-only">{t("availability.back", { screen: viewLabel(origin) })}</span>
          <span aria-hidden="true">{viewLabel(origin)}</span>
        </Button>
      )}
      <PageHeader title={t("availability.title")} description={t("availability.subtitle", { count: partySize })} />
    </div>
  );
}

/**
 * Every time of a day a party of a given size can still be booked; a tap on one opens the booking form at that
 * time. It has no entry in the menu: it opens from the New reservation form and the + sheet, and its header leads
 * back to the screen it was opened from (`from` in the address), the floor plan when there is none.
 */
export function AvailabilityView({ venueId, timezone }: { venueId: string; timezone?: string }) {
  const [date, setDate] = useUrlDate();
  const [partySize, setPartySize] = useUrlPartySize();
  const [slot, setSlot] = useState<{ time: string } | null>(null);

  return (
    <div className="space-y-5">
      <AvailabilityHeader partySize={partySize} />
      <AvailabilityControls date={date} onDateChange={setDate} partySize={partySize} onPartySizeChange={setPartySize} />
      <AvailabilityDay venueId={venueId} timezone={timezone} date={date} partySize={partySize} onSelect={(time) => setSlot({ time })} />
      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={slot?.time ?? ""}
        partySize={partySize}
        open={Boolean(slot)}
        onOpenChange={(open) => !open && setSlot(null)}
        freeTimesLink={false}
      />
    </div>
  );
}
