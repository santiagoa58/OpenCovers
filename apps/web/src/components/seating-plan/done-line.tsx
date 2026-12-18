import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { listText } from "@/lib/list-text";
import { patchParty, setRules } from "@/lib/seating-draft";
import { AddTablesButton } from "./add-tables-button";
import type { Suggestion } from "./read-suggestion";
import { stayText } from "./stay-text";
import type { PlanScreen } from "./use-plan-screen";
import type { Done } from "./use-suggesting";

const WAY = "mt-2 h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal sm:min-h-8";

/** What sharing a table did, in one line: who shares, and at which tables. */
function SharingLine({ screen, sharing }: { screen: PlanScreen; sharing: NonNullable<Suggestion["sharing"]> }) {
  const t = useT();
  const tables = listText(sharing.tables.map((id) => screen.words.at([id])));
  const alone = screen.state.entry.plan.rules?.shareUpTo === 1;
  return (
    <p>
      {alone
        ? t("seating.share.doneAlone", { count: sharing.guests, tables })
        : t("seating.share.done", { count: sharing.parties, tables })}
    </p>
  );
}

/** Letting small parties share tables, with what it would do. Nothing changes until it is tapped. */
function ShareOffer({ screen, offer }: { screen: PlanScreen; offer: NonNullable<Suggestion["shareOption"]> }) {
  const t = useT();
  const effect =
    offer.unseated === 0
      ? t("seating.share.effectAll", { count: offer.tables, instead: offer.parties })
      : t("seating.share.effectSome", { count: offer.unseated });
  const use = () => screen.edits.changeAndSeat((plan) => setRules(plan, (rules) => ({ ...rules, shareUpTo: offer.upTo })));
  return (
    <div className="mt-2">
      <p>{effect}</p>
      <Button size="sm" variant="outline" className={WAY} disabled={screen.locked} onClick={use}>
        {offer.upTo === 1 ? t("seating.share.useAlone") : t("seating.share.useUpTo", { count: offer.upTo })}
      </Button>
    </div>
  );
}

/** One shorter visit for every new party, offered when it seats more of them. Nothing changes until it is tapped. */
function ShorterVisits({ screen, offer }: { screen: PlanScreen; offer: NonNullable<Suggestion["shorterVisits"]> }) {
  const t = useT();
  const time = stayText(offer.minutes, t);
  const use = () => {
    const { rows } = screen.state;
    screen.edits.changeAndSeat(
      (plan) => rows.reduce((next, row) => (!row.stored && row.stay > offer.minutes ? patchParty(next, row, { stay: offer.minutes }) : next), plan),
      offer.minutes,
    );
  };
  return (
    <div className="mt-2">
      <p>
        {offer.unseated === 0
          ? t("seating.suggestion.shorterAll", { time, count: offer.shortened })
          : t("seating.suggestion.shorterSome", { time, count: offer.unseated })}
      </p>
      <Button size="sm" variant="outline" className={WAY} disabled={screen.locked} onClick={use}>
        {t("seating.suggestion.useShorter", { time })}
      </Button>
    </div>
  );
}

/** The parties a keep-apart instruction leaves without a table: the person's own rule, so it is said, not undone. */
function KeptApart({ screen, done }: { screen: PlanScreen; done: Suggestion }) {
  const t = useT();
  const names = done.leftOut.filter(({ reason }) => reason === "kept_apart").map(({ row }) => screen.words.name(row.ref));
  if (names.length === 0) return null;
  return <p className="mt-1">{t("seating.share.keptApart", { count: names.length, names: listText(names) })}</p>;
}

/**
 * What the app did by itself after a list was added or an instruction changed, in one line, and the choices that seat
 * the rest when someone is left: first those that change nobody's time, then shorter visits.
 */
export function DoneLine({ screen, done }: { screen: PlanScreen; done: Done }) {
  const t = useT();
  const given = done.seated + done.moved;
  const givenText =
    done.visits === undefined ? t("seating.suggestion.doneGiven", { count: given }) : t("seating.suggestion.doneGivenVisits", { count: given, time: stayText(done.visits, t) });
  // TODO(seating-plan): when the room is full the line only counts who is left ("2 parties have no table"); it does
  // not say what each needs (guests, arrival and until when), and KeptApart names only parties kept apart. Choosing
  // between more tables, a shared table or a shorter visit means reading the list below. Name each left-out party
  // with guests and time span.
  const left = done.without.length;
  const title = left === 0 ? t("seating.suggestion.doneAll") : t("seating.suggestion.doneLeft", { count: left });
  return (
    <InlineAlert tone="info" title={title} reveal={done}>
      {given !== 0 && <p>{givenText}</p>}
      {done.sharing && <SharingLine screen={screen} sharing={done.sharing} />}
      {left !== 0 && <KeptApart screen={screen} done={done} />}
      {left !== 0 && done.shareOption && <ShareOffer screen={screen} offer={done.shareOption} />}
      {left !== 0 && (
        <div className="mt-2">
          <AddTablesButton screen={screen} />
        </div>
      )}
      {left !== 0 && done.shorterVisits && <ShorterVisits screen={screen} offer={done.shorterVisits} />}
    </InlineAlert>
  );
}
