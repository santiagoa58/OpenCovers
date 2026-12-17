import { AgendaDay } from "./agenda-day";
import { useNavigation } from "@/components/layout/navigation";
import { UnfinishedPlanBanner } from "@/components/seating-plan/plan-entry";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useUrlDate } from "@/lib/url-state";
import { AgendaHeader } from "./agenda-header";
import { RowDialogs } from "./row-dialogs";
import { useRowTargets } from "./use-row-targets";

export function AgendaView({ venueId }: { venueId: string }) {
  const [date, setDate] = useUrlDate();
  const readOnly = useNavigation()?.role === "read";
  const targets = useRowTargets();
  const actions = useReservationActions(venueId);

  return (
    <div className="space-y-6">
      <AgendaHeader venueId={venueId} date={date} onDateChange={setDate} readOnly={readOnly} />
      <UnfinishedPlanBanner venueId={venueId} date={date} />
      <AgendaDay venueId={venueId} date={date} readOnly={readOnly} targets={targets} actions={actions} />
      <RowDialogs venueId={venueId} readOnly={readOnly} targets={targets} actions={actions} />
    </div>
  );
}
