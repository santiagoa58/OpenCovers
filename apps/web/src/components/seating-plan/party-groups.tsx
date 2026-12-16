import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { FilterChips } from "@/components/ui/filter-chips";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AnimatedRows } from "@/components/ui/motion-list";
import { useT } from "@/i18n";
import { applyEdits, keepEdit, resetParty, type Plan, type PlanRow } from "@/lib/seating-draft";
import { ALL_DAY, type ServiceGroup } from "@/lib/seating-services";
import { formatClockRange } from "@/lib/time-format";
import { useUiStore } from "@/stores/ui-store";
import { PartyRow } from "./party-row";
import type { PlanScreen } from "./use-plan-screen";

/** One party of the plan, with what can be done about it wired to the plan. */
function PlanPartyRow({ screen, party }: { screen: PlanScreen; party: PlanRow }) {
  const nav = useNavigation();
  const { state, view, edits, words, told, locked } = screen;
  const settle = (make: (plan: Plan) => Plan) => edits.settle(party, make);
  return (
    <PartyRow
      row={party}
      words={words}
      problems={told.get(party.ref) ?? []}
      mark={state.marks.get(party.ref)}
      overbooking={state.overbooking.get(party.ref)}
      disabled={locked}
      onOpen={() => party.elsewhere !== "gone" && view.setOpenRef(party.ref)}
      onFix={(fix) => settle((plan) => applyEdits(plan, state.rows, fix.edits))}
      onKeep={() => settle((plan) => keepEdit(plan, party))}
      onReset={() => settle((plan) => resetParty(plan, party.ref))}
      onAddTable={canEditSetup(nav?.role) ? () => nav?.goTo("setup", "room") : undefined}
    />
  );
}

/** One service with its parties, which a tap on the heading folds shut. */
function ServiceSection({ screen, group }: { screen: PlanScreen; group: ServiceGroup }) {
  const t = useT();
  const timeFormat = useUiStore((ui) => ui.timeFormat);
  const { view } = screen;
  const closed = view.folded.includes(group.name);
  return (
    <Collapsible
      asChild
      open={!closed}
      onOpenChange={(open) => view.setFolded((names) => (open ? names.filter((name) => name !== group.name) : [...names, group.name]))}
    >
      <section className="overflow-hidden rounded-xl border bg-card">
        <h2>
          <CollapsibleTrigger
            className="flex min-h-11 w-full items-center justify-between gap-3 bg-muted/50 px-4 py-2 text-left text-sm transition-colors outline-none hover:bg-muted active:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span className="min-w-0">
              <span className="inline-block font-semibold first-letter:uppercase">{group.name || t("seating.otherTimes")}</span>
              {group.hours && (
                <span className="text-muted-foreground tabular-nums">
                  {" "}
                  · {formatClockRange(group.hours.from, group.hours.to, timeFormat)}
                </span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-2 text-muted-foreground">
              {t("seating.parties", { count: group.rows.length })}
              <ChevronDownIcon aria-hidden="true" className={cn("size-4 transition-transform duration-base", closed && "-rotate-90")} />
            </span>
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent asChild>
          <ul className="relative divide-y border-t animate-reveal">
            <AnimatedRows>
              {group.rows.map((party) => (
                <PlanPartyRow key={party.ref} screen={screen} party={party} />
              ))}
            </AnimatedRows>
          </ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

/** The service to look at, when the day has more than one. */
function ServiceFilter({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { groups, shown, view, state } = screen;
  return (
    <FilterChips
      label={t("seating.filter")}
      value={shown.length === groups.length ? ALL_DAY : view.service}
      onChange={(next) => view.setService(next === view.service ? ALL_DAY : next)}
      options={[
        {
          value: ALL_DAY,
          label: t("seating.allDay"),
          count: state.rows.length,
        },
        ...groups.map((group) => ({
          value: group.name,
          label: <span className="inline-block first-letter:uppercase">{group.name || t("seating.otherTimes")}</span>,
          count: group.rows.length,
        })),
      ]}
    />
  );
}

/** The parties of the day under their service. */
export function PartyGroups({ screen }: { screen: PlanScreen }) {
  const { groups, shown, view } = screen;
  return (
    <div className={cn("min-w-0 space-y-3", view.pane !== "parties" && "@max-5xl:hidden")}>
      {groups.length > 1 && <ServiceFilter screen={screen} />}
      {shown.map((group) => (
        <ServiceSection key={group.name || "other"} screen={screen} group={group} />
      ))}
    </div>
  );
}
