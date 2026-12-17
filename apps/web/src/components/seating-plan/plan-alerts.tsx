import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { ApiError, type PlanPartyRef } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { refOf, type PlanRow } from "@/lib/seating-draft";
import { useSeatingStore } from "@/stores/seating-store";
import { DoneLine } from "./done-line";
import type { PlanScreen } from "./use-plan-screen";

/** The engine refused the plan, and which party it names when it does. */
function ApplyFailure({ failure, rows }: { failure: unknown; rows: PlanRow[] }) {
  const t = useT();
  const failedParty = failure instanceof ApiError ? (failure.details?.party as PlanPartyRef | undefined) : undefined;
  const failedName = failedParty && rows.find((one) => one.ref === refOf(failedParty))?.name;
  return (
    <InlineAlert
      className="scroll-mt-24"
      reveal={failure}
      title={failedName ? t("seating.applyFailedFor", { name: failedName }) : t("seating.applyFailed")}
    >
      {errorMessage(failure, "", { complete: true })}
    </InlineAlert>
  );
}

/** What went wrong with keeping or sending the plan, and with asking the engine about it. */
export function PlanAlerts({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const unsaved = useSeatingStore((store) => store.unsaved);
  const { state, applying, unknown } = screen;
  return (
    <>
      {unsaved && <InlineAlert tone="warning">{t("seating.unsaved")}</InlineAlert>}
      {unknown && (
        <InlineAlert tone="warning" className="scroll-mt-24" reveal={state.entry.sent} title={t("seating.unknown.title")}>
          {t("seating.unknown.reason")}
        </InlineAlert>
      )}
      {applying.failure != null && <ApplyFailure failure={applying.failure} rows={state.rows} />}
      {state.checkError && (
        <InlineAlert
          action={
            <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={state.recheck}>
              {t("common.tryAgain")}
            </Button>
          }
        >
          {errorMessage(state.checkError, t("seating.checkFailed"))}
        </InlineAlert>
      )}
    </>
  );
}

/** What went wrong with the tables that were suggested, and what the app did by itself. */
export function SuggestAlerts({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { outdated, error, done } = screen.suggesting;
  return (
    <>
      {done && <DoneLine screen={screen} done={done} />}
      {outdated && <InlineAlert tone="warning">{t("seating.suggestion.outdated")}</InlineAlert>}
      {error != null && <InlineAlert>{errorMessage(error, t("seating.suggestFailed"))}</InlineAlert>}
    </>
  );
}
