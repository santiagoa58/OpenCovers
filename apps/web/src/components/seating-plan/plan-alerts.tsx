import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { ApiError, type PlanPartyRef } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { patchParty, refOf, type PlanRow } from "@/lib/seating-draft";
import { useSeatingStore } from "@/stores/seating-store";
import { AddTablesButton } from "./add-tables-button";
import type { Suggestion } from "./read-suggestion";
import { stayText } from "./stay-text";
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

/** One shorter visit for every new party, offered when it seats more of them. Nothing changes until it is tapped. */
function ShorterVisits({ screen, offer }: { screen: PlanScreen; offer: NonNullable<Suggestion["shorterVisits"]> }) {
  const t = useT();
  const time = stayText(offer.minutes, t);
  const use = () => {
    const { rows } = screen.state;
    screen.edits.change((plan) =>
      rows.reduce((next, row) => (!row.stored && row.stay > offer.minutes ? patchParty(next, row, { stay: offer.minutes }) : next), plan),
    );
    screen.suggesting.suggestNext();
  };
  return (
    <>
      <p className="mt-1">
        {offer.unseated === 0
          ? t("seating.suggestion.shorterAll", { time, count: offer.shortened })
          : t("seating.suggestion.shorterSome", { time, count: offer.unseated })}
      </p>
      <Button size="sm" variant="outline" className="mt-2 min-h-11 sm:min-h-8" onClick={use}>
        {t("seating.suggestion.useShorter", { time })}
      </Button>
    </>
  );
}

/** What the app did by itself after a list was added, in one line, and the one choice that seats more when it is left to make. */
function DoneLine({ screen, done }: { screen: PlanScreen; done: Suggestion }) {
  const t = useT();
  const given = done.seated + done.moved;
  const left = done.without.length;
  const title = left === 0 ? t("seating.suggestion.doneAll") : t("seating.suggestion.doneLeft", { count: left });
  // Offered only while someone is left without a table.
  const offer = left === 0 ? null : done.shorterVisits;
  return (
    <InlineAlert tone="info" title={title} reveal={done}>
      {given !== 0 && <p>{t("seating.suggestion.doneGiven", { count: given })}</p>}
      {left !== 0 && (
        <div className="mt-2">
          <AddTablesButton screen={screen} />
        </div>
      )}
      {offer && <ShorterVisits screen={screen} offer={offer} />}
    </InlineAlert>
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
