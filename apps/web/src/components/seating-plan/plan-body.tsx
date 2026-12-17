import { CalendarPlusIcon, ChartGanttIcon, LayoutGridIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";
import { minutesOf } from "@/lib/seating-draft";
import { ALL_DAY } from "@/lib/seating-services";
import { BusyStrip } from "./busy-strip";
import { PartyGroups } from "./party-groups";
import { PlanRoom } from "./plan-room";
import { PlanTimeline } from "./plan-timeline";
import type { PlanScreen } from "./use-plan-screen";
import type { PlanPane } from "./use-plan-view";

/*
 * Three views of one day, sharing one time and one party picked out:
 * - a phone or a tablet shows one at a time, chosen with one switch;
 * - a wider screen shows the parties, or the schedule and the room side by side;
 * - a screen wide enough for the list beside both (27rem, then about 35rem for each) shows all three, with no switch.
 */
/** On a phone or a tablet the schedule and the room are one at a time. */
const oneAtATime = (pane: PlanPane, own: PlanPane) => cn(pane !== own && "@max-5xl:hidden");

/** The switch between the views: three on a phone or a tablet, two where the schedule and the room fit together. */
function PaneSwitch({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { view } = screen;
  const parties = { value: "parties" as const, label: t("seating.pane.parties"), icon: UsersIcon };
  return (
    <>
      <SegmentedControl
        fill
        className="@5xl:hidden"
        label={t("seating.pane")}
        value={view.pane}
        onChange={view.setPane}
        options={[
          parties,
          { value: "schedule", label: t("seating.pane.schedule"), icon: ChartGanttIcon },
          { value: "room", label: t("seating.pane.room"), icon: LayoutGridIcon },
        ]}
      />
      <SegmentedControl
        className="@max-5xl:hidden @min-[100rem]:hidden"
        label={t("seating.pane")}
        value={view.pane === "parties" ? "parties" : "schedule"}
        onChange={view.setPane}
        options={[parties, { value: "schedule", label: t("seating.pane.scheduleAndRoom"), icon: ChartGanttIcon }]}
      />
    </>
  );
}

/** The parties, the tables over the day and the room at one time. */
export function PlanBody({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, view, words, groups, shown, busiest, edits, locked, moment, venueId } = screen;
  if (state.rows.length === 0) {
    return <EmptyState icon={CalendarPlusIcon} title={t("seating.empty.title")} description={t("seating.empty.description")} />;
  }
  const move = (party: Parameters<typeof edits.move>[0], from: string, to: string) => void edits.move(party, from, to);
  return (
    <>
      <PaneSwitch screen={screen} />
      <div className="grid items-start gap-6 @min-[100rem]:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <PartyGroups screen={screen} className={cn(view.pane !== "parties" && "@max-[100rem]:hidden")} />
        <div className={cn("min-w-0 space-y-3", view.pane === "parties" && "@max-[100rem]:hidden")}>
          <BusyStrip moment={moment} />
          <p className="text-sm text-muted-foreground">{t("seating.timeline.hint")}</p>
          <div className="grid items-start gap-4 @5xl:grid-cols-2">
            <div className={cn("min-w-0", oneAtATime(view.pane, "schedule"))}>
              <PlanTimeline
                moment={moment}
                tables={state.dayTables}
                words={words}
                marks={state.marks}
                disabled={locked}
                view={`${view.pane}:${shown.length === groups.length ? ALL_DAY : view.service}`}
                startAt={minutesOf(busiest?.rows[0]?.time ?? "00:00")}
                onMove={move}
              />
            </div>
            <div className={cn("min-w-0", oneAtATime(view.pane, "room"))}>
              <PlanRoom venueId={venueId} moment={moment} tables={state.dayTables} words={words} marks={state.marks} disabled={locked} onMove={move} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
