import { useEffect, useRef, useState } from "react";
import {
  CalendarPlusIcon,
  ChevronDownIcon,
  ClipboardListIcon,
  LayoutGridIcon,
  PlusIcon,
  Redo2Icon,
  SparklesIcon,
  Undo2Icon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";
import { AsyncContent } from "@/components/async-content";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { InlineAlert } from "@/components/inline-alert";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { useLayouts } from "@/hooks/use-layouts";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import { api, ApiError, type PlanPartyRef, type PlanProblem, type SeatFirst } from "@/lib/api";
import { longDate } from "@/lib/date";
import type { GuestList } from "@/lib/guest-list";
import { errorMessage } from "@/lib/error-message";
import {
  addParties,
  applyEdits,
  checkRequest,
  isEmptyPlan,
  keepEdit,
  minutesOf,
  patchParty,
  refOf,
  resetParty,
  type PartyPatch,
  type Plan,
  type PlanRow,
} from "@/lib/seating-draft";
import { ALL_DAY, groupByService, type ServiceGroup } from "@/lib/seating-services";
import { formatClockRange } from "@/lib/time-format";
import { setUrlParams } from "@/lib/url-state";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { useUiStore } from "@/stores/ui-store";
import { AddListDialog } from "./add-list-dialog";
import { AddPartyDialog } from "./add-party-dialog";
import { CheckListDialog } from "./check-list-dialog";
import { PartyRow } from "./party-row";
import { PartySheet } from "./party-sheet";
import { PlanTimeline } from "./plan-timeline";
import { ReviewDialog } from "./review-dialog";
import { readSuggestion, SuggestionDialog, type Suggestion } from "./suggestion-dialog";
import { useApplyPlan, usePlan } from "./use-plan";
import { planWords } from "./words";
import { useTimeDisplay } from "@/lib/time-format";

const SEAT_FIRST: SeatFirst[] = ["biggest_groups", "most_guests", "most_parties"];

const guestsOf = (group: ServiceGroup) => group.rows.reduce((sum, row) => sum + row.partySize, 0);
const overlap = (a: PlanRow, b: PlanRow) => minutesOf(a.time) < minutesOf(b.time) + b.stay && minutesOf(b.time) < minutesOf(a.time) + a.stay;

/**
 * The worksheet for one day. Nothing here is real until Apply: parties can be added and moved freely, what does not
 * fit is said with ways out, and the whole plan is made real at once or not at all.
 */
export function SeatingPlanView({ venueId, date }: { venueId: string; date: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const timeFormat = useUiStore((ui) => ui.timeFormat);
  const nav = useNavigation();
  const state = usePlan(venueId, date);
  const services = useServices(venueId);
  const layouts = useLayouts(venueId);
  const { key, entry, rows, problems, waiting, conflicts, changed, fresh } = state;
  const { edit, undo, redo, discard, setSeatFirst, showList } = useSeatingStore.getState();
  const unsaved = useSeatingStore((store) => store.unsaved);
  const read = useSeatingStore((store) => store.list);
  const applying = useApplyPlan(venueId, date, state);
  const [pane, setPane] = useState<"parties" | "tables">("parties");
  const [service, setService] = useState(ALL_DAY);
  const [folded, setFolded] = useState<string[]>([]);
  const shownRef = useRef<string | null>(null);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "list" | "review" | "discard" | null>(null);
  const [suggestion, setSuggestion] = useState<{
    plan: Plan;
    read: Suggestion;
  } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<unknown>(null);
  const [outdated, setOutdated] = useState(false);
  // Read by Add a list while one from the assistant was being checked: it comes next.
  const [nextList, setNextList] = useState<GuestList | null>(null);
  const [listsChecked, setListsChecked] = useState(0);
  const latestRows = useRef(rows);
  useEffect(() => {
    latestRows.current = rows;
  }, [rows]);
  const statusRef = useRef<HTMLParagraphElement>(null);

  const words = planWords(rows, state.tables, t, displayTime);
  // A plan whose answer never came is settled first: another edit would be an edit of nobody knows what.
  const unknown = entry.sent !== null && !applying.sending;
  const locked = entry.sent !== null;
  const change = (make: (plan: Plan) => Plan, step?: string) => {
    applying.clearFailure();
    setSuggestError(null);
    setOutdated(false);
    edit(key, make, step);
  };
  // A table that was taken off the floor plan meanwhile leaves the party with the next table it is given.
  const known = (ids: string[]) => ids.filter((id) => state.tables.some((table) => table.id === id));
  const patch = (row: PlanRow, value: PartyPatch) =>
    change(
      (plan) => patchParty(plan, row, value.tables ? { ...value, tables: known(value.tables) } : value),
      // A number is typed digit by digit, and is one thing to undo.
      value.partySize === undefined ? undefined : `guests:${row.ref}`,
    );
  const closeList = () => {
    showList(nextList && { key, list: nextList });
    setNextList(null);
    setListsChecked((count) => count + 1);
  };

  const groups = groupByService(rows, services.data?.services ?? [], date);
  const shown = groups.filter((group) => service === ALL_DAY || group.name === service || !groups.some((other) => other.name === service));
  // The tables follow the filter: the parties of that service, and whoever else is at a table while they are.
  const inService = shown.flatMap((group) => group.rows);
  const inView = rows.filter((party) => inService.some((other) => overlap(party, other)));
  // A day with lunch and dinner opens where the most guests are.
  const busiest = [...shown].sort((a, b) => guestsOf(b) - guestsOf(a))[0];
  const told = new Map<string, PlanProblem[]>();
  for (const problem of problems) {
    const [about] = problem.parties.map(refOf);
    if (about) told.set(about, [...(told.get(about) ?? []), problem]);
  }
  const toSettle = rows.filter((row) => row.elsewhere !== null || told.has(row.ref));
  const left = waiting + conflicts;
  const openRow = rows.find((row) => row.ref === openRef && row.elsewhere !== "gone") ?? null;
  const addTable = canEditSetup(nav?.role) ? () => nav?.goTo("setup", "room") : undefined;

  /** The next party with something to settle after the one shown last, and round again from the top. */
  function showNext() {
    const last = rows.findIndex((row) => row.ref === shownRef.current);
    const next = toSettle.find((row) => rows.indexOf(row) > last) ?? toSettle[0];
    if (!next) return;
    shownRef.current = next.ref;
    setPane("parties");
    setService(ALL_DAY);
    setFolded([]);
    // After the row is on the page.
    setTimeout(() => {
      const element = document.getElementById(`plan-party-${next.ref}`);
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
      element?.focus({ preventScroll: true });
    }, 0);
  }

  /** Settle something under a party. The button that did it goes, so the focus stays with the party, or with what is left. */
  function settle(party: PlanRow, make: (plan: Plan) => Plan) {
    change(make);
    setTimeout(() => (document.getElementById(`plan-party-${party.ref}`) ?? statusRef.current)?.focus({ preventScroll: true }), 0);
  }

  /** Drop a party on another table. Tables that the floor layout joins at its time are left and taken together. */
  async function move(dropped: PlanRow, from: string, to: string) {
    const some = layouts.data && [...layouts.data.layouts, ...layouts.data.choices].some((one) => one.changes?.joins.length);
    const joins = some ? await api.getLayouts(venueId, { date, time: dropped.time }).then((view) => view.on.changes.joins, () => []) : [];
    const together = (id: string) => joins.find((join) => join.tables.includes(id))?.tables ?? [id];
    // Another move may have been made while this one was looked up, and it stays.
    const party = latestRows.current.find((row) => row.ref === dropped.ref);
    if (!party) return;
    const left = together(from);
    const taken = to ? together(to) : [];
    const tables = [...party.tables.filter((id) => !left.includes(id) && !taken.includes(id)), ...taken];
    patch(party, { tables, pinned: tables.length > 0 });
  }

  async function suggest() {
    setSuggesting(true);
    setSuggestError(null);
    setOutdated(false);
    try {
      const answer = await api.checkSeatingPlan(venueId, checkRequest(entry.plan, rows, date, "suggest", entry.seatFirst));
      setSuggestion({ plan: entry.plan, read: readSuggestion(answer, rows) });
    } catch (error) {
      setSuggestError(error);
    } finally {
      setSuggesting(false);
    }
  }

  const failedParty = applying.failure instanceof ApiError ? (applying.failure.details?.party as PlanPartyRef | undefined) : undefined;
  const failedName = failedParty && rows.find((one) => one.ref === refOf(failedParty))?.name;
  const row = (party: PlanRow) => (
    <PartyRow
      key={party.ref}
      row={party}
      words={words}
      problems={told.get(party.ref) ?? []}
      mark={state.marks.get(party.ref)}
      overbooking={state.overbooking.get(party.ref)}
      disabled={locked}
      onOpen={() => party.elsewhere !== "gone" && setOpenRef(party.ref)}
      onFix={(fix) => settle(party, (plan) => applyEdits(plan, rows, fix.edits))}
      onKeep={() => settle(party, (plan) => keepEdit(plan, party))}
      onReset={() => settle(party, (plan) => resetParty(plan, party.ref))}
      onAddTable={addTable}
    />
  );
  const seats = (count: number) => t("seating.parties", { count });

  return (
    <div className="@container space-y-4" data-testid="seating-plan">
      <PageHeader
        inline
        title={t("seating.title")}
        description={
          <>
            <span className="inline-block first-letter:uppercase">{longDate(date)}</span>
            {!state.pending && ` · ${seats(state.parties)} · ${t("common.guests", { count: state.guests })}`}
          </>
        }
        actions={
          <Button variant="outline" onClick={() => setUrlParams({ plan: null })}>
            <XIcon aria-hidden="true" />
            {t("common.close")}
          </Button>
        }
      />

      <AsyncContent
        loading={state.pending && !state.error}
        error={state.error}
        retrying={state.reloading}
        onRetry={state.reload}
        what={t("seating.loadWhat")}
        empty={false}
        emptyContent={null}
        loadingContent={
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">{t("seating.intro")}</p>
        {unsaved && <InlineAlert tone="warning">{t("seating.unsaved")}</InlineAlert>}
        {unknown && (
          <InlineAlert tone="warning" className="scroll-mt-24" reveal={entry.sent} title={t("seating.unknown.title")}>
            {t("seating.unknown.reason")}
          </InlineAlert>
        )}
        {applying.failure != null && (
          <InlineAlert
            className="scroll-mt-24"
            reveal={applying.failure}
            title={failedName ? t("seating.applyFailedFor", { name: failedName }) : t("seating.applyFailed")}
          >
            {errorMessage(applying.failure, "", { complete: true })}
          </InlineAlert>
        )}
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

        <div className="grid grid-cols-2 items-center gap-2 max-2xs:grid-cols-1 @3xl:flex">
          <Button variant="outline" disabled={locked} onClick={() => setDialog("add")}>
            <PlusIcon aria-hidden="true" />
            {t("seating.add")}
          </Button>
          <Button variant="outline" disabled={locked} onClick={() => setDialog("list")}>
            <ClipboardListIcon aria-hidden="true" />
            {t("seating.list.add")}
          </Button>
          {/* Who goes first is a question of tonight, so it is asked where tables are suggested and not in Settings. */}
          <div className="col-span-full flex flex-wrap items-center justify-between gap-2 @3xl:ml-auto @3xl:flex-nowrap">
            <Label htmlFor="seat-first" className="shrink-0">
              {t("seating.seatFirst")}
            </Label>
            <NativeSelect
              id="seat-first"
              className="w-auto min-w-40"
              disabled={locked}
              value={entry.seatFirst}
              onChange={(event) => setSeatFirst(key, event.target.value as SeatFirst)}
            >
              {SEAT_FIRST.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`seating.seatFirst.${choice}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button
            // With parties that need a table and nothing done about it yet, this is the next step.
            variant={fresh && changed.length === 0 && waiting + state.needTable > 0 ? "default" : "secondary"}
            className="@max-3xl:col-span-full"
            disabled={locked || suggesting || rows.length === 0}
            onClick={() => void suggest()}
          >
            <SparklesIcon aria-hidden="true" />
            {suggesting ? t("seating.suggesting") : t("seating.suggest")}
          </Button>
        </div>
        {outdated && <InlineAlert tone="warning">{t("seating.suggestion.outdated")}</InlineAlert>}
        {suggestError != null && <InlineAlert>{errorMessage(suggestError, t("seating.suggestFailed"))}</InlineAlert>}

        {rows.length === 0 ? (
          <EmptyState icon={CalendarPlusIcon} title={t("seating.empty.title")} description={t("seating.empty.description")} />
        ) : (
          <>
            <SegmentedControl
              fill
              className="@5xl:hidden"
              label={t("seating.pane")}
              value={pane}
              onChange={setPane}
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
              <div className={cn("min-w-0 space-y-3", pane !== "parties" && "@max-5xl:hidden")}>
                {groups.length > 1 && (
                  <FilterChips
                    label={t("seating.filter")}
                    value={shown.length === groups.length ? ALL_DAY : service}
                    onChange={(next) => setService(next === service ? ALL_DAY : next)}
                    options={[
                      {
                        value: ALL_DAY,
                        label: t("seating.allDay"),
                        count: rows.length,
                      },
                      ...groups.map((group) => ({
                        value: group.name,
                        label: <span className="inline-block first-letter:uppercase">{group.name || t("seating.otherTimes")}</span>,
                        count: group.rows.length,
                      })),
                    ]}
                  />
                )}
                {shown.map((group) => {
                  const closed = folded.includes(group.name);
                  return (
                    <section key={group.name || "other"} className="overflow-hidden rounded-xl border bg-card">
                      <h2>
                        <button
                          type="button"
                          aria-expanded={!closed}
                          onClick={() => setFolded((names) => (closed ? names.filter((name) => name !== group.name) : [...names, group.name]))}
                          className="flex min-h-11 w-full items-center justify-between gap-3 bg-muted/50 px-4 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
                            {seats(group.rows.length)}
                            <ChevronDownIcon aria-hidden="true" className={cn("size-4 transition-transform", closed && "-rotate-90")} />
                          </span>
                        </button>
                      </h2>
                      {!closed && <ul className="divide-y border-t">{group.rows.map(row)}</ul>}
                    </section>
                  );
                })}
              </div>
              <div className={cn("min-w-0 @5xl:sticky @5xl:top-20", pane !== "tables" && "@max-5xl:hidden")}>
                <PlanTimeline
                  rows={inView}
                  tables={state.tables}
                  words={words}
                  marks={state.marks}
                  disabled={locked}
                  view={`${pane}:${shown.length === groups.length ? ALL_DAY : service}`}
                  startAt={minutesOf(busiest?.rows[0]?.time ?? "00:00")}
                  onOpen={setOpenRef}
                  onMove={(party, from, to) => void move(party, from, to)}
                />
              </div>
            </div>
          </>
        )}

        {/* Above the bottom bar of a phone, so the state of the plan and the way out are always in reach. */}
        <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border bg-background/95 p-2 pl-3 shadow-lg backdrop-blur lg:bottom-4">
          <p ref={statusRef} tabIndex={-1} className="min-w-0 text-sm outline-none" role="status" data-testid="plan-status">
            <span className={cn("font-semibold", unknown && "text-warning")}>
              {unknown ? t("seating.unknown.status") : changed.length ? t("seating.changes", { count: changed.length }) : t("seating.noChanges")}
            </span>
            {!unknown && !fresh && !state.checkError && <span className="block text-muted-foreground">{t("seating.checking")}</span>}
            {!unknown && fresh && left > 0 && (
              <span className={cn("block", conflicts > 0 ? "text-destructive" : "text-warning")}>{t("seating.toSettle", { count: left })}</span>
            )}
            {!unknown && fresh && left === 0 && state.needTable > 0 && <span className="block text-warning">{t("layouts.need", { count: state.needTable })}</span>}
            {!unknown && fresh && left === 0 && state.needTable === 0 && changed.length > 0 && <span className="block text-success">{t("seating.fits")}</span>}
          </p>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label={t("seating.undo")} disabled={locked || entry.past.length === 0} onClick={() => undo(key)}>
              <Undo2Icon />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("seating.redo")}
              disabled={locked || entry.future.length === 0}
              onClick={() => redo(key)}
            >
              <Redo2Icon />
            </Button>
          </div>
          {/* Saving is always in sight. While something is left to fix it waits, and the button beside it leads there. */}
          <div className="flex items-center gap-2 max-sm:basis-full max-sm:*:flex-1">
            {locked ? (
              <Button disabled={applying.sending} onClick={() => void applying.again()}>
                {applying.sending ? t("seating.applying") : t("seating.unknown.again")}
              </Button>
            ) : (
              <>
                {toSettle.length > 0 && (
                  <Button variant="outline" onClick={showNext}>
                    {t("seating.showNext")}
                  </Button>
                )}
                <Button
                  disabled={changed.length === 0 || !fresh || left > 0}
                  onClick={() => {
                    applying.clearFailure();
                    setDialog("review");
                  }}
                >
                  {t("seating.review")}
                </Button>
              </>
            )}
          </div>
        </div>
        {!isEmptyPlan(entry.plan) && !applying.sending && (
          <Button variant="ghost" className="text-muted-foreground" onClick={() => setDialog("discard")}>
            {t("seating.discard")}
          </Button>
        )}
      </AsyncContent>

      <PartySheet
        row={openRow}
        state={state}
        words={words}
        venueId={venueId}
        date={date}
        onPatch={(value) => openRow && patch(openRow, value)}
        onReset={() => openRow && change((plan) => resetParty(plan, openRow.ref))}
        onClose={() => setOpenRef(null)}
      />
      {dialog === "add" && (
        <AddPartyDialog
          state={state}
          venueId={venueId}
          date={date}
          onClose={() => setDialog(null)}
          onAdd={(party) => {
            change((plan) => addParties(plan, [party]));
            setDialog(null);
          }}
        />
      )}
      {dialog === "list" && (
        <AddListDialog
          venueId={venueId}
          onClose={() => setDialog(null)}
          onAddByHand={() => setDialog("add")}
          onRead={(list) => {
            setDialog(null);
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
          onAdd={(parties) => {
            change((plan) => addParties(plan, parties));
            closeList();
          }}
          onChangeDay={(day) => {
            showList({ key: planKey(venueId, day), list: read.list });
            setUrlParams({ plan: day });
          }}
        />
      )}
      {suggestion && (
        <SuggestionDialog
          suggestion={suggestion.read}
          words={words}
          onClose={() => setSuggestion(null)}
          onUse={() => {
            // An answer about another plan than the one on screen is not used.
            if (suggestion.plan === entry.plan) change((plan) => applyEdits(plan, rows, suggestion.read.edits));
            else setOutdated(true);
            setSuggestion(null);
          }}
        />
      )}
      {dialog === "review" && (
        <ReviewDialog
          state={state}
          words={words}
          onClose={() => setDialog(null)}
          onApply={() => {
            // Closed first: an open dialog holds the page still, and the answer may need to be brought into view.
            setDialog(null);
            void applying.apply();
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === "discard"}
        title={t("seating.discard.title", { count: Math.max(changed.length, 1) })}
        description={t("seating.discard.description")}
        confirmLabel={t("seating.discard")}
        keepLabel={t("seating.review.back")}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          discard(key);
          setDialog(null);
        }}
      />
    </div>
  );
}
