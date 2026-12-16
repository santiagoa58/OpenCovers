import { useMemo } from "react";
import { useAgenda } from "@/hooks/use-agenda";
import { useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { NO_CHANGES } from "@/lib/layouts";
import { allocatedMinutes, bookingMinutes, busiestMoment, planningConflicts, tablesInRoom, tightTurnovers } from "@/lib/planning-conflicts";

/**
 * What is wrong with the plan of a day: actual overlaps, more parties at the busiest time than tables, short
 * allocations and table resets. Null while it is loading.
 */
export function usePlanningAnalysis(venueId: string, date: string) {
  const agenda = useAgenda(venueId, date);
  const tables = useTables(venueId);
  const config = useVenueConfig(venueId);

  const analysis = useMemo(() => {
    const reservations = agenda.data?.reservations;
    const venueTables = tables.data?.tables;
    const turnTimes = config.data?.turnTimes;
    if (!reservations || !venueTables || !config.data) return null;
    const active = reservations.filter((r) => r.status === "booked" || r.status === "seated");
    return {
      conflicts: planningConflicts(reservations, venueTables, turnTimes),
      turnovers: tightTurnovers(reservations, venueTables, turnTimes),
      exceptions: active.filter((r) =>
        r.durationMinutes != null &&
        allocatedMinutes(r, turnTimes) < bookingMinutes(turnTimes, r.partySize)),
      peak: busiestMoment(reservations, turnTimes),
      turnTimes,
    };
  }, [agenda.data, tables.data, config.data]);

  // How many tables there are at the busiest time depends on the floor layout on then.
  const latest = analysis?.peak.at(-1);
  const layouts = useLayouts(latest ? venueId : null, latest && { date: latest.date, time: latest.time });

  if (!analysis) return null;
  const tableCount = tablesInRoom(tables.data?.tables ?? [], layouts.data?.on.changes ?? NO_CHANGES, analysis.peak);
  return {
    ...analysis,
    peakParties: analysis.peak.length,
    tableCount,
    capacityConflict: !layouts.isPending && analysis.peak.length > tableCount,
  };
}

export type PlanningAnalysis = NonNullable<ReturnType<typeof usePlanningAnalysis>>;
