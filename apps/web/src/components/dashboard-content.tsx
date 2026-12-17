import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import type { Role } from "@/lib/api";
import { AgendaView } from "./agenda/agenda-view";
import { AvailabilityView } from "./availability/availability-view";
import { FloorView } from "./floor/floor-view";
import type { ViewId } from "./layout/nav-items";
import { PlanListView } from "./plan-list/plan-list-view";
import { SeatingPlanView } from "./seating-plan/plan-view";
import { SetupView } from "./setup/setup-view";
import { TeamView } from "./team/team-view";
import type { useOpenVenue } from "./use-open-venue";
import { EmptyVenues } from "./venue/empty-venues";
import { WaitlistView } from "./waitlist/waitlist-view";

interface ScreenProps {
  venueId: string;
  timezone: string | undefined;
  role: Role | undefined;
  active: ViewId;
  planDate: string | null;
}

/** What the main area shows: the restaurants while they load or fail, the first one to create, or the open screen. */
export function DashboardContent({ open, active, planDate }: { open: ReturnType<typeof useOpenVenue>; active: ViewId; planDate: string | null }) {
  const t = useT();
  const { venuesQuery, venues, openVenueId, role, timezone } = open;
  if (venuesQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (venuesQuery.isError && !venuesQuery.data) {
    return <LoadError title={t("layout.dashboard.loadVenues")} error={venuesQuery.error} retrying={venuesQuery.isRefetching} onRetry={() => void venuesQuery.refetch()} />;
  }
  if (venues.length === 0) return <EmptyVenues />;
  if (!openVenueId) return null;
  return (
    // Keyed by screen, so each one arrives with the same short rise instead of snapping in. Keyed by
    // restaurant too: what a screen had selected, typed or opened belongs to the restaurant it was for.
    <div key={`${openVenueId}:${planDate ?? active}`} className="animate-enter">
      <Screen venueId={openVenueId} timezone={timezone} role={role} active={active} planDate={planDate} />
    </div>
  );
}

/** The seating plan of a day when one is open over the screen, otherwise the screen that is picked. */
function Screen({ venueId, timezone, role, active, planDate }: ScreenProps) {
  if (planDate) return <SeatingPlanView venueId={venueId} date={planDate} />;
  switch (active) {
    case "agenda":
      return <AgendaView venueId={venueId} />;
    case "plan":
      return <PlanListView venueId={venueId} />;
    case "floor":
      return <FloorView venueId={venueId} timezone={timezone} />;
    case "availability":
      return <AvailabilityView venueId={venueId} timezone={timezone} />;
    case "waitlist":
      return <WaitlistView venueId={venueId} />;
    case "team":
      return role === "admin" ? <TeamView venueId={venueId} /> : null;
    case "setup":
      return <SetupView venueId={venueId} role={role} />;
  }
}
