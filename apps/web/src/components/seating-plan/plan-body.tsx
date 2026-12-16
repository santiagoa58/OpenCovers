import { CalendarPlusIcon, LayoutGridIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";
import { minutesOf } from "@/lib/seating-draft";
import { ALL_DAY } from "@/lib/seating-services";
import { PartyGroups } from "./party-groups";
import { PlanTimeline } from "./plan-timeline";
import type { PlanScreen } from "./use-plan-screen";

/** The parties and the tables over the day, side by side on a wide screen and one at a time on a phone. */
export function PlanBody({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, view, words, groups, shown, inView, busiest, edits, locked } = screen;
  if (state.rows.length === 0) {
    return <EmptyState icon={CalendarPlusIcon} title={t("seating.empty.title")} description={t("seating.empty.description")} />;
  }
  return (
    <>
      <SegmentedControl
        fill
        className="@5xl:hidden"
        label={t("seating.pane")}
        value={view.pane}
        onChange={view.setPane}
        options={[
          {
            value: "parties",
            label: t("seating.pane.parties"),
            icon: UsersIcon,
          },
          {
            value: "tables",
            label: t("seating.pane.tables"),
            icon: LayoutGridIcon,
          },
        ]}
      />
      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <PartyGroups screen={screen} />
        <div className={cn("min-w-0 @5xl:sticky @5xl:top-20", view.pane !== "tables" && "@max-5xl:hidden")}>
          <PlanTimeline
            rows={inView}
            tables={state.tables}
            words={words}
            marks={state.marks}
            disabled={locked}
            view={`${view.pane}:${shown.length === groups.length ? ALL_DAY : view.service}`}
            startAt={minutesOf(busiest?.rows[0]?.time ?? "00:00")}
            onOpen={view.setOpenRef}
            onMove={(party, from, to) => void edits.move(party, from, to)}
          />
        </div>
      </div>
    </>
  );
}
