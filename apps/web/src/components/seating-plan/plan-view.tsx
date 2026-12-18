import { XIcon } from "lucide-react";
import { AsyncContent } from "@/components/async-content";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { isEmptyPlan } from "@/lib/seating-draft";
import { setUrlParams } from "@/lib/url-state";
import { PlanAlerts, SuggestAlerts } from "./plan-alerts";
import { PlanBody } from "./plan-body";
import { PlanDialogs } from "./plan-dialogs";
import { PlanStatusBar } from "./plan-status-bar";
import { PlanRules } from "./plan-rules";
import { PlanToolbar } from "./plan-toolbar";
import { useHeight } from "./use-height";
import { usePlanScreen, type PlanScreen } from "./use-plan-screen";

/** The title with the day, how many parties and guests it holds, and the way out of the worksheet. */
function PlanHeader({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, date } = screen;
  return (
    <PageHeader
      inline
      title={t("seating.title")}
      description={
        <>
          <span className="inline-block first-letter:uppercase">{longDate(date)}</span>
          {!state.pending && ` · ${t("seating.parties", { count: state.parties })} · ${t("common.guests", { count: state.guests })}`}
        </>
      }
      actions={
        <Button variant="outline" onClick={() => setUrlParams({ plan: null })}>
          <XIcon aria-hidden="true" />
          {t("common.close")}
        </Button>
      }
    />
  );
}

/** Everything the worksheet holds once the day is read. */
function Worksheet({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, applying, view } = screen;
  const [barRef, barHeight] = useHeight<HTMLDivElement>();
  return (
    <>
      {/* Said until the first change: after it the bar at the bottom says what is not saved. */}
      {state.rows.length > 0 && state.changed.length === 0 && <p className="text-sm text-muted-foreground">{t("seating.intro")}</p>}
      <PlanAlerts screen={screen} />
      <PlanToolbar screen={screen} />
      {state.rows.length > 0 && <PlanRules screen={screen} />}
      <SuggestAlerts screen={screen} />
      {/* The save bar floats over the end of the list: the list keeps a bar's height free below it, so its last row scrolls clear. */}
      <div className="space-y-4" data-testid="plan-content" style={{ paddingBottom: barHeight }}>
        <PlanBody screen={screen} />
      </div>
      {/* A day with no party and no step made has nothing to save or take back. */}
      {(state.rows.length > 0 || state.entry.past.length + state.entry.future.length > 0) && <PlanStatusBar screen={screen} barRef={barRef} />}
      {/* TODO(draft): Discard stays offered while the plan waits on an unknown save (entry.sent). Confirming
          drops the idempotency key (see `discard` in seating-store.ts), and the text does not say the plan may
          already be saved. Hide it then, or warn. */}
      {!isEmptyPlan(state.entry.plan) && !applying.sending && (
        <Button variant="ghost" className="text-muted-foreground" onClick={() => view.setDialog("discard")}>
          {/* With nothing changed, what is left to take back is the day's seating rules and the parties kept at their table. */}
          {t(state.changed.length > 0 ? "seating.discard" : "seating.clearRules")}
        </Button>
      )}
    </>
  );
}

/**
 * The worksheet for one day. Nothing here is real until Apply: parties can be added and moved freely, what does not
 * fit is said with ways out, and the whole plan is made real at once or not at all.
 */
export function SeatingPlanView({ venueId, date }: { venueId: string; date: string }) {
  const t = useT();
  const screen = usePlanScreen(venueId, date);
  const { state } = screen;
  return (
    <div className="@container space-y-4" data-testid="seating-plan">
      <PlanHeader screen={screen} />
      <AsyncContent
        loading={state.pending && !state.error}
        error={state.error}
        retrying={state.reloading}
        onRetry={state.reload}
        what={t("seating.loadWhat")}
        empty={false}
        emptyContent={null}
        className="space-y-4"
        loadingContent={
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        }
      >
        <Worksheet screen={screen} />
      </AsyncContent>
      <PlanDialogs screen={screen} />
    </div>
  );
}
