import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useT } from "@/i18n";
import type { GuestList } from "@/lib/guest-list";
import { addParties, type NewParty, pairParties, resetParty, unpairParties } from "@/lib/seating-draft";
import { joinedRef, joinParties, separateParty } from "@/lib/seating-join";
import { setUrlParams } from "@/lib/url-state";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { AddListDialog } from "./add-list-dialog";
import { AddTablesDialog } from "./add-tables-button";
import { ChangeTableDialog } from "./change-table-dialog";
import { AddPartyDialog } from "./add-party-dialog";
import { CheckListDialog } from "./check-list-dialog";
import { PartySheet } from "./party-sheet";
import { ReviewDialog } from "./review-dialog";
import { applySuggestion } from "./read-suggestion";
import { SuggestionDialog } from "./suggestion-dialog";
import type { PlanScreen } from "./use-plan-screen";
import type { Suggesting } from "./use-suggesting";

/** Everything the plan can change about the party that was opened. */
function PartySheetOf({ screen }: { screen: PlanScreen }) {
  const { state, view, edits, words, venueId, date } = screen;
  // TODO(seating-plan): the sheet follows `openRef` only through the row it finds. When the party leaves the plan
  // (the assistant removes or joins it, Undo, a colleague cancels it) the sheet closes without a word, and openRef
  // stays set, so Redo or Undo reopens it later by itself. Clear openRef when the row is gone and say why it closed.
  const openRow = state.rows.find((row) => row.ref === view.openRef && row.elsewhere !== "gone") ?? null;
  return (
    <PartySheet
      row={openRow}
      state={state}
      words={words}
      venueId={venueId}
      date={date}
      onPatch={(value) => openRow && edits.patch(openRow, value)}
      onJoin={(other) => {
        if (!openRow) return;
        // At the table either of them has: the check says when it is too small for everyone.
        // TODO(seating-plan): only one table survives a join. If both parties hold a table (one kept by hand), the
        // other's table and its pin are dropped silently. Offer the choice, or keep the pinned table.
        const tables = openRow.tables.length ? openRow.tables : (state.rows.find((row) => row.ref === other)?.tables ?? []);
        edits.change((plan) => joinParties(plan, state.rows, [openRow.ref, other], tables, true));
        view.setOpenRef(joinedRef([openRow.ref, other]));
      }}
      onSeparate={() => {
        if (!openRow) return;
        edits.change((plan) => separateParty(plan, state.rows, openRow.ref));
        view.setOpenRef(null);
      }}
      onPair={(other, kind) => openRow && edits.changeAndSeat((plan) => pairParties(plan, openRow.ref, other, kind))}
      onUnpair={(other) => openRow && edits.changeAndSeat((plan) => unpairParties(plan, openRow.ref, other))}
      onReset={() => openRow && edits.change((plan) => resetParty(plan, openRow.ref))}
      onClose={() => view.setOpenRef(null)}
    />
  );
}

/** The list being checked, the one read meanwhile that comes next, and what adding one does. */
function useLists(screen: PlanScreen) {
  const { key } = screen.state;
  const showList = useSeatingStore((store) => store.showList);
  // Read by Add a list while one from the assistant was being checked: it comes next.
  const [nextList, setNextList] = useState<GuestList | null>(null);
  const [listsChecked, setListsChecked] = useState(0);
  const closeList = () => {
    showList(nextList && { key, list: nextList });
    setNextList(null);
    setListsChecked((count) => count + 1);
  };
  // A host gives each party a table of its own: that much is done at once, and said in one line.
  const addList = (parties: NewParty[]) => {
    const { answer } = useSeatingStore.getState().list ?? {};
    if (answer) {
      // The assistant read this list: it finds the tables, as part of the same step, and says in the chat how it went.
      const step = `seat:${crypto.randomUUID()}`;
      screen.edits.change((plan) => addParties(plan, parties), step);
      answer({ count: parties.length, step });
    } else {
      screen.edits.changeAndSeat((plan) => addParties(plan, parties));
    }
    closeList();
  };
  return { setNextList, listsChecked, closeList, addList };
}

/** Adding a party by hand, adding a list for the assistant to read, and checking what it read. */
function AddDialogs({ screen }: { screen: PlanScreen }) {
  const { state, view, edits, words, venueId, date, locked } = screen;
  const { key } = state;
  const read = useSeatingStore((store) => store.list);
  const showList = useSeatingStore((store) => store.showList);
  const { setNextList, listsChecked, closeList, addList } = useLists(screen);
  return (
    <>
      {view.dialog === "add" && (
        <AddPartyDialog
          state={state}
          venueId={venueId}
          date={date}
          onClose={() => view.setDialog(null)}
          onAdd={(party) => {
            edits.change((plan) => addParties(plan, [party]));
            view.setDialog(null);
          }}
        />
      )}
      {view.dialog === "list" && (
        <AddListDialog
          venueId={venueId}
          onClose={() => view.setDialog(null)}
          onAddByHand={() => view.setDialog("add")}
          onRead={(list) => {
            view.setDialog(null);
            if (read?.key === key) setNextList(list);
            else showList({ key, list });
          }}
        />
      )}
      {/* Opened by Add a list, or by the assistant when it read one in the chat. */}
      {read?.key === key && !state.pending && !locked && (
        <CheckListDialog
          key={listsChecked}
          list={read.list}
          state={state}
          words={words}
          venueId={venueId}
          date={date}
          onClose={closeList}
          onAdd={addList}
          onChangeDay={(day) => {
            showList({ ...read, key: planKey(venueId, day) });
            setUrlParams({ plan: day });
          }}
        />
      )}
    </>
  );
}

/**
 * Told in the plan, not in a dialog: a suggestion the app asked for by itself, and one that moves nobody while parties
 * are still without a table, whose next step is one of the ways out the plan offers beside it.
 */
const toldInPlan = ({ auto, read }: NonNullable<Suggesting["suggestion"]>) => auto || (read.moves.length === 0 && read.without.length > 0);

/** A suggestion told in the plan goes in it at once, as one step Undo takes back. */
function useAutoSuggestion(screen: PlanScreen) {
  const { state, edits, suggesting } = screen;
  const { suggestion } = suggesting;
  useEffect(() => {
    if (!suggestion || !toldInPlan(suggestion)) return;
    suggesting.dismiss();
    if (suggestion.plan !== state.entry.plan) return suggesting.markOutdated();
    if (suggestion.read.edits.length || suggestion.read.joins.length) edits.change((plan) => applySuggestion(plan, state.rows, suggestion.read), suggestion.step);
    suggesting.setDone({ ...suggestion.read, visits: suggestion.visits });
  });
}

/** The suggested tables, the last look before the plan is sent, and the question before it is thrown away. */
function DecisionDialogs({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, view, edits, suggesting, applying, words } = screen;
  const { key, entry, rows, changed } = state;
  const { suggestion } = suggesting;
  useAutoSuggestion(screen);
  return (
    <>
      {suggestion && !toldInPlan(suggestion) && (
        <SuggestionDialog
          suggestion={suggestion.read}
          words={words}
          onClose={suggesting.dismiss}
          onUse={() => {
            // An answer about another plan than the one on screen is not used.
            if (suggestion.plan === entry.plan) edits.change((plan) => applySuggestion(plan, rows, suggestion.read));
            else suggesting.markOutdated();
            suggesting.dismiss();
          }}
        />
      )}
      {view.dialog === "review" && (
        <ReviewDialog
          date={screen.date}
          state={state}
          words={words}
          left={screen.left}
          onClose={() => view.setDialog(null)}
          onApply={() => {
            // Closed first: an open dialog holds the page still, and the answer may need to be brought into view.
            view.setDialog(null);
            void applying.apply();
          }}
        />
      )}
      <ConfirmDialog
        open={view.dialog === "discard"}
        title={changed.length > 0 ? t("seating.discard.title", { count: changed.length }) : t("seating.clearRules.title")}
        description={t(changed.length > 0 ? "seating.discard.description" : "seating.clearRules.description")}
        confirmLabel={t(changed.length > 0 ? "seating.discard" : "seating.clearRules")}
        keepLabel={t("seating.review.back")}
        onClose={() => view.setDialog(null)}
        // TODO(seating-plan): a user reported that on a phone the first tap on Discard only closed the plan and the
        // draft was still there; not reproduced. Check: (1) the assistant sheet, a modal dialog on a phone that
        // returnToChat reopens after a tool, stacking over this one so the first tap lands on its layer; (2) an in-
        // flight auto suggestion or assistant call writing the entry again after discard (the store starts from
        // NO_ENTRY); (3) closing the plan through the URL while this dialog animates out. Test with both open and
        // one tap.
        onConfirm={() => {
          // Nothing is left to do on a plan that was thrown away: the screen behind it is the one to be on.
          useSeatingStore.getState().discard(key);
          view.setDialog(null);
          setUrlParams({ plan: null });
        }}
      />
    </>
  );
}

/** The sheet of one party and every dialog of the worksheet. */
export function PlanDialogs({ screen }: { screen: PlanScreen }) {
  return (
    <>
      <PartySheetOf screen={screen} />
      <AddDialogs screen={screen} />
      <DecisionDialogs screen={screen} />
      <AddTablesDialog screen={screen} />
      <ChangeTableDialog screen={screen} />
    </>
  );
}
