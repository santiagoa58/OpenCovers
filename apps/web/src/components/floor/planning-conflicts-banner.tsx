import { InlineAlert } from "@/components/inline-alert";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useT } from "@/i18n";
import { allocatedMinutes, bookingMinutes } from "@/lib/planning-conflicts";
import { useTimeDisplay } from "@/lib/time-format";
import { usePlanningAnalysis, type PlanningAnalysis } from "./use-planning-analysis";

/** Warn about actual overlaps, short allocations and table resets separately.
 * A venue-wide duration change must never make already-valid stored allocations appear conflicted. */
export function PlanningConflictsBanner({ venueId, date }: { venueId: string; date: string }) {
  const t = useT();
  const analysis = usePlanningAnalysis(venueId, date);

  if (!analysis) return null;
  const { conflicts, turnovers, exceptions, capacityConflict } = analysis;
  if (!conflicts.length && !turnovers.length && !exceptions.length && !capacityConflict) return null;
  const actualConflicts = conflicts.length > 0 || capacityConflict;
  // Two parties at one table cannot be. More parties than tables means some wait for a table: work to do, in amber.
  let tone: "error" | "warning" | "info" = "info";
  let summary = t("floor.planning.savedIssues");
  if (conflicts.length > 0) {
    tone = "error";
    summary = t("floor.planning.conflicts", { count: conflicts.length });
  } else if (capacityConflict) {
    tone = "warning";
    summary = t("floor.planning.capacityHeading");
  }

  return (
    // It is on the page from the start and answers nothing the host just did, so it is not read out over them.
    <InlineAlert quiet tone={tone} data-testid="floor-planning-conflicts">
      <Collapsible className="font-normal">
        <CollapsibleTrigger className="cursor-pointer text-left font-medium">{summary}</CollapsibleTrigger>
        <CollapsibleContent>
          {actualConflicts && <ActualConflicts analysis={analysis} />}
          {exceptions.length > 0 && <ShortAllocations analysis={analysis} />}
          {turnovers.length > 0 && <TightTurnovers analysis={analysis} />}
        </CollapsibleContent>
      </Collapsible>
    </InlineAlert>
  );
}

function ActualConflicts({ analysis }: { analysis: PlanningAnalysis }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { conflicts, capacityConflict, peakParties, tableCount } = analysis;
  return (
    <>
      {conflicts.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{t("floor.planning.details")}</p>}
      {capacityConflict && (
        <p className="mt-2 text-sm font-medium text-warning" data-testid="floor-peak-parties-warning">
          {t("floor.planning.insufficientTables", { parties: peakParties, tables: tableCount })}
        </p>
      )}
      {conflicts.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm" data-testid="floor-actual-conflicts">
          {conflicts.map(({ tableId, tableName, earlier, later, overlapMinutes }) => (
            <li key={`${tableId}:${earlier.id}:${later.id}`} className="border-t pt-2">
              <strong>{t("floor.planning.table", { table: tableName })}:</strong>{" "}
              {earlier.guest.name || t("agenda.rowGuestless")} ({displayTime(earlier.time)}){" "}
              <span aria-hidden="true">→</span>{" "}
              {later.guest.name || t("agenda.rowGuestless")} ({displayTime(later.time)})
              <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">
                {t("floor.planning.overlap", { minutes: overlapMinutes })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ShortAllocations({ analysis: { exceptions, turnTimes } }: { analysis: PlanningAnalysis }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <section className="mt-3 space-y-2 border-t pt-3 text-sm">
      <h3 className="font-semibold">{t("floor.planning.shortHeading")}</h3>
      <p className="text-muted-foreground">{t("floor.planning.shortDescription")}</p>
      <ul className="space-y-1">
        {exceptions.map((r) => (
          <li key={r.id}>
            {t("floor.planning.shortRow", {
              guest: r.guest.name || t("agenda.rowGuestless"),
              time: displayTime(r.time),
              minutes: allocatedMinutes(r, turnTimes),
              defaultMinutes: bookingMinutes(turnTimes, r.partySize),
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TightTurnovers({ analysis: { turnovers } }: { analysis: PlanningAnalysis }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <section className="mt-3 space-y-2 border-t pt-3 text-sm">
      <h3 className="font-semibold">{t("floor.planning.turnHeading")}</h3>
      <p className="text-muted-foreground">{t("floor.planning.turnDescription")}</p>
      <ul className="space-y-1">
        {turnovers.map((turn) => (
          <li key={`${turn.tableId}:${turn.earlier.id}:${turn.later.id}`}>
            {t("floor.planning.turnRow", {
              table: turn.tableName,
              earlier: turn.earlier.guest.name || t("agenda.rowGuestless"),
              later: turn.later.guest.name || t("agenda.rowGuestless"),
              time: displayTime(turn.later.time),
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}
