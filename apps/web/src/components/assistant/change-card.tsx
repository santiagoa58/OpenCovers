import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArmchairIcon,
  ArrowRightLeftIcon,
  BanIcon,
  CalendarPlusIcon,
  CheckCheckIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  CircleXIcon,
  ClockIcon,
  GlobeIcon,
  Grid2x2CheckIcon,
  Grid2x2PlusIcon,
  HourglassIcon,
  ListPlusIcon,
  ListXIcon,
  LoaderCircleIcon,
  PencilLineIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  StoreIcon,
  Trash2Icon,
  Undo2Icon,
  UserCogIcon,
  UserMinusIcon,
  UserPlusIcon,
  UserXIcon,
  UtensilsIcon,
} from "lucide-react";
import { cn } from "cn";
import { StatusBadge } from "@/components/agenda/status-badge";
import { Button } from "@/components/ui/button";
import { useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useWaitlist } from "@/hooks/use-waitlist";
import { useT, type MessageKey } from "@/i18n";
import { FieldMessage } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { api, ApiError, type Reservation, type Table, type WaitlistEntry } from "@/lib/api";
import { refreshVenueData } from "@/lib/assistant-api";
import { undoWindow } from "@/lib/deferred";
import { apiErrorText, errorMessage, isApiError } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import { Row, Shift, Who } from "./change-rows";
import {
  canUndo,
  changedCount,
  changeKind,
  changePhase,
  changeTitle,
  count,
  isFinal,
  isLayout,
  isRemoval,
  isSetup,
  modifyRows,
  names,
  record,
  refusedOnes,
  reservationIdOf,
  resultReservation,
  shortDate,
  tableNames,
  text,
  undoChange,
  undoMany,
  undoneIds,
  type ChangeKind,
  type ModifyRow,
  type ToolCall,
} from "./changes";
import { heldWords } from "./held";
import { layoutOutcome, layoutRefusal, layoutSentence } from "./layout-changes";
import { FindTables, LayoutDetails, useLayoutChange } from "./layout-details";
import { ManyDetails, useManyReservations } from "./many-details";
import { useAssistantSession } from "./session";
import { SetupDetails, useSetupChange } from "./setup-details";

const KIND_ICON: Record<ChangeKind, ComponentType<{ className?: string }>> = {
  modify: PencilLineIcon,
  move: ArrowRightLeftIcon,
  seat: ArmchairIcon,
  finish: CheckCheckIcon,
  noShow: UserXIcon,
  rebook: RotateCcwIcon,
  cancel: BanIcon,
  create: CalendarPlusIcon,
  walkIn: UserPlusIcon,
  waitlistAdd: ListPlusIcon,
  waitlistSeat: ArmchairIcon,
  waitlistRemove: ListXIcon,
  cancelMany: BanIcon,
  seatMany: ArmchairIcon,
  finishMany: CheckCheckIcon,
  noShowMany: UserXIcon,
  rebookMany: RotateCcwIcon,
  hoursSave: ClockIcon,
  hoursRemove: Trash2Icon,
  tableSave: UtensilsIcon,
  tableRemove: Trash2Icon,
  bookingRules: SlidersHorizontalIcon,
  onlineBooking: GlobeIcon,
  publicProfile: StoreIcon,
  memberRole: UserCogIcon,
  memberRemove: UserMinusIcon,
  layoutUse: Grid2x2CheckIcon,
  layoutNew: Grid2x2PlusIcon,
  layoutSave: PencilLineIcon,
  layoutRemove: Trash2Icon,
  layoutEnd: Undo2Icon,
  layoutDrop: Undo2Icon,
  layoutUndo: Undo2Icon,
  unknown: PencilLineIcon,
};

/** What an applied change says of itself. The kinds that name a table or a time are worded in `Outcome`. */
const DONE: Partial<Record<ChangeKind, MessageKey>> = {
  seat: "assistant.done.seated",
  finish: "assistant.done.finished",
  noShow: "assistant.done.noShow",
  rebook: "assistant.done.rebooked",
  cancel: "assistant.done.cancelled",
  waitlistAdd: "assistant.done.waitlistAdded",
  waitlistRemove: "waitlist.removed",
  cancelMany: "assistant.done.cancelledMany",
  seatMany: "assistant.done.seatedMany",
  finishMany: "assistant.done.finishedMany",
  noShowMany: "assistant.done.noShowMany",
  rebookMany: "assistant.done.rebookedMany",
  hoursRemove: "assistant.done.hoursRemoved",
  tableRemove: "assistant.done.tableRemoved",
  bookingRules: "setup.venue.saved",
  onlineBooking: "onlinebooking.saved",
  publicProfile: "publicprofile.saved",
  memberRole: "assistant.done.roleChanged",
  memberRemove: "team.removal.simple",
};

/** Why a change that is applied cannot be taken back, and the way round. */
const FINAL_NOTE: Partial<Record<ChangeKind, MessageKey>> = {
  cancel: "assistant.card.cancelFinal",
  cancelMany: "assistant.card.cancelManyFinal",
  waitlistRemove: "assistant.card.waitlistRemoveFinal",
  memberRemove: "assistant.card.memberRemoveFinal",
};

/** The answers of the assistant's own tools that are not codes of the API. */
const REFUSED: Record<string, MessageKey> = {
  opening_hours_need_both_times: "assistant.refused.bothTimes",
  table_not_found: "assistant.refused.tableNotFound",
  table_name_taken: "assistant.refused.tableNameTaken",
  extra_table_of_a_layout: "assistant.refused.extraTable",
};

/**
 * One change the assistant proposes. While it waits for the person it is a card with the two buttons, and nothing
 * else in the conversation has those. Once decided it is a record that only reads: a worded, coloured status and,
 * while the engine can still take the change back, Undo.
 */
export function ChangeCard({ call }: { call: ToolCall }) {
  const { held, sentHere } = useAssistantSession();
  const phase = changePhase(call);
  if (phase === "draft") return null;
  // A change of the layouts that cannot be done is answered at once, for the assistant to put right: nobody was asked.
  if (isLayout(call) && !call.approvalId) return null;
  if (phase !== "pending" || sentHere.includes(call.id)) return <Outcome call={call} />;
  return held.includes(call.id) ? <Holding call={call} /> : <Preview call={call} />;
}

function Preview({ call }: { call: ToolCall }) {
  const t = useT();
  const { venueId, remember, reportReady, decide, working } = useAssistantSession();
  const kind = changeKind(call);
  const Icon = KIND_ICON[kind];
  const destructive = isRemoval(kind);
  const setup = useSetupChange(call);
  const many = useManyReservations(call);
  const layout = useLayoutChange(call, true);
  const reservationId = reservationIdOf(call);
  const tables = useTables(venueId).data?.tables ?? [];
  const reservation = useQuery({
    queryKey: ["reservation", venueId, reservationId],
    queryFn: () => api.getReservation(venueId, reservationId as string),
    enabled: Boolean(reservationId),
  });

  useEffect(() => {
    if (reservation.data) remember(call.id, reservation.data);
  }, [call.id, reservation.data, remember]);

  const onWaitlist = kind === "waitlistSeat" || kind === "waitlistRemove";
  const waitlist = useWaitlist(onWaitlist ? venueId : null, text(call.input.date));
  const entry = waitlist.data?.entries.find((item) => item.id === text(call.input.entryId));

  const read = reservationId ? reservation : onWaitlist ? waitlist : null;
  const error = setup.error ?? (isLayout(call) && !layout.data && !layout.isFetching ? layout.error : null) ?? (read && !read.data && !read.isFetching ? read.error : null);
  const missing = Boolean(error);
  const waiting = !missing && (!setup.ready || (isLayout(call) && !layout.data) || (read !== null && (!read.data || (onWaitlist && !entry && read.isFetching))));
  const refused = setup.blocked ?? (onWaitlist && !waiting && !entry ? "assistant.refused.notOnWaitlist" : undefined);
  const blocked = refused ? t(refused) : layout.data?.ok === false ? layoutRefusal(layout.data, false) : undefined;
  const bulk = call.name === "changeManyReservations";
  const edits = kind === "modify" || kind === "move";
  const nothingToDo =
    setup.changesNothing ||
    (bulk && (many.loading || many.missing > 0 || many.reservations.length === 0)) ||
    (edits && reservation.data !== undefined && modifyRows(call, reservation.data, tables).length === 0);
  const ready = !waiting && !missing && !blocked && !nothingToDo;
  useEffect(() => reportReady(call.id, ready), [call.id, ready, reportReady]);
  const headingId = `assistant-change-${call.id}`;

  return (
    <section
      data-pending-change
      aria-labelledby={headingId}
      className={cn(
        "overflow-hidden rounded-xl border-2 bg-card shadow-sm duration-300 animate-in fade-in-0 slide-in-from-bottom-1",
        destructive ? "border-destructive/50" : "border-tint/45",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold tracking-wide uppercase",
          destructive ? "bg-destructive-solid text-white" : "bg-primary text-primary-foreground",
        )}
      >
        <HourglassIcon aria-hidden="true" className="size-3.5" />
        {t("assistant.status.pending")}
      </p>
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
            destructive ? "bg-danger-soft text-destructive" : "bg-accent text-accent-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className={cn("text-sm leading-7 font-semibold", destructive && "text-destructive")}>
            {changeTitle(call)}
          </h3>
        </div>
      </div>

      <div className="px-3.5 pt-2.5 pb-3 text-sm">
        {waiting ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
            {isSetup(call) || isLayout(call) ? t("common.loading") : t("assistant.card.loading")}
          </p>
        ) : missing ? (
          <>
            <FieldMessage>
              {errorMessage(error, t(isLayout(call) ? "assistant.layout.loadFailed" : isSetup(call) ? "assistant.card.loadSetupFailed" : onWaitlist ? "assistant.card.loadWaitlistFailed" : "assistant.card.loadFailed"))}
            </FieldMessage>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => (isLayout(call) ? void layout.refetch() : read ? void read.refetch() : setup.again())}>
              {t("common.tryAgain")}
            </Button>
          </>
        ) : isSetup(call) ? (
          <SetupDetails call={call} change={setup} />
        ) : isLayout(call) ? (
          layout.data?.ok && <LayoutDetails outcome={layout.data} tables={tables} />
        ) : bulk ? (
          <ManyDetails call={call} many={many} />
        ) : (
          !blocked && <Details call={call} kind={kind} reservation={reservation.data} entry={entry} tables={tables} />
        )}
        {blocked && <FieldMessage className={setup.subject && "mt-2"}>{blocked}</FieldMessage>}
        {isFinal(kind) && !waiting && !missing && !blocked && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.cancelNote")}</p>}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t bg-muted/40 px-3.5 py-2.5 sm:flex sm:justify-end">
        <Button variant="outline" size="sm" disabled={working} onClick={() => decide([call], false)}>
          {t("assistant.dismiss")}
        </Button>
        <Button
          variant={destructive ? "destructive" : "default"}
          size="sm"
          disabled={working || !ready}
          onClick={() => decide([call], true)}
        >
          {t("assistant.apply")}
        </Button>
      </div>
    </section>
  );
}

interface DetailsProps {
  call: ToolCall;
  kind: ChangeKind;
  reservation?: Reservation;
  entry?: WaitlistEntry;
  tables: Table[];
}

function Details({ call, kind, reservation, entry, tables }: DetailsProps) {
  const t = useT();
  const time = useTimeDisplay();
  const { today } = useAssistantSession();
  const auto = <span className="text-muted-foreground">{t("assistant.value.autoTables")}</span>;
  const picked = names(call.input.tables);
  const guest = text(call.input.guestName) ?? <span className="text-muted-foreground">{t("assistant.value.unnamed")}</span>;
  const party = count(call.input.partySize);

  if (reservation) {
    const rows = kind === "modify" || kind === "move" ? modifyRows(call, reservation, tables) : [];
    const next = text(call.input.status);
    return (
      <>
        <Who name={reservation.guest.name} partySize={reservation.partySize} time={time(reservation.time)} date={reservation.date === today ? undefined : shortDate(reservation.date)} />
        <dl className="mt-2.5 space-y-1.5">
          {rows.map((row) => (
            <Change key={row.field} row={row} />
          ))}
          {kind === "cancel" && (
            <Row label={t("assistant.field.status")}>
              <Shift before={<StatusBadge status={reservation.status} />} after={<StatusBadge status="cancelled" />} />
            </Row>
          )}
          {next && call.name === "setReservationStatus" && (
            <Row label={t("assistant.field.status")}>
              <Shift before={<StatusBadge status={reservation.status} />} after={<StatusBadge status={next} />} />
            </Row>
          )}
        </dl>
        {(kind === "modify" || kind === "move") && rows.length === 0 && (
          <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.nothingChanges")}</p>
        )}
        {kind === "finish" && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.freesTable")}</p>}
      </>
    );
  }

  if (entry) {
    return (
      <dl className="space-y-1.5">
        <Row label={t("assistant.field.guest")}>
          {entry.guestName || <span className="text-muted-foreground">{t("assistant.value.unnamed")}</span>}
        </Row>
        {entry.date && entry.date !== today && <Row label={t("assistant.field.date")}>{shortDate(entry.date)}</Row>}
        <Row label={t("assistant.field.party")}>{t("common.guests", { count: entry.partySize })}</Row>
        {kind === "waitlistSeat" && <Row label={t("assistant.field.tables")}>{auto}</Row>}
      </dl>
    );
  }

  const date = text(call.input.date);
  const at = text(call.input.time);
  const note = text(call.input.note);
  return (
    <dl className="space-y-1.5">
      <Row label={t("assistant.field.guest")}>{guest}</Row>
      {date && <Row label={t("assistant.field.date")}>{shortDate(date)}</Row>}
      {at && <Row label={t("assistant.field.time")}>{time(at)}</Row>}
      {kind === "walkIn" && <Row label={t("assistant.field.time")}>{t("assistant.value.now")}</Row>}
      {party !== undefined && <Row label={t("assistant.field.party")}>{t("common.guests", { count: party })}</Row>}
      {kind !== "waitlistAdd" && (
        <Row label={t("assistant.field.tables")}>{picked?.length ? tableNames(picked, tables).join(", ") : auto}</Row>
      )}
      {note && <Row label={t("assistant.field.note")}>{note}</Row>}
    </dl>
  );
}

function Change({ row }: { row: ModifyRow }) {
  const t = useT();
  const time = useTimeDisplay();
  const show = (value: ModifyRow["before"]): string => {
    if (Array.isArray(value)) return value.length ? value.join(", ") : t("assistant.value.noTables");
    if (row.field === "party") return t("common.guests", { count: Number(value) });
    if (row.field === "time") return time(String(value));
    if (row.field === "date") return shortDate(String(value));
    return String(value) || t("assistant.value.empty");
  };
  const label = {
    date: t("assistant.field.date"),
    time: t("assistant.field.time"),
    party: t("assistant.field.party"),
    tables: t("assistant.field.tables"),
    name: t("assistant.field.name"),
    note: t("assistant.field.note"),
  }[row.field];
  const before = show(row.before);
  const after = show(row.after);
  // A name or a note that was empty has no "before" worth an arrow: the new text is the whole change.
  const added = (row.field === "name" || row.field === "note") && row.before === "";
  return (
    <Row label={label}>
      {added ? <span className="font-semibold">{after}</span> : <Shift before={before} after={after} spoken={t("assistant.card.becomes", { before, after })} />}
    </Row>
  );
}

/**
 * A change with no way back that the person applied, in the few seconds before it is sent. Nothing has happened yet, so Undo here
 * simply brings the two buttons back.
 */
function Holding({ call }: { call: ToolCall }) {
  const t = useT();
  const { before, release } = useAssistantSession();
  const who = before[call.id]?.guest.name;
  // The bar under the card empties over the window, so the person sees how long Undo stays.
  const [draining, setDraining] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDraining(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ChangeRecord
      tone="danger"
      icon={LoaderCircleIcon}
      spin
      status={heldWords(call).status}
      title={changeTitle(call)}
      who={who}
      note={heldWords(call).note}
      action={
        <Button variant="outline" size="sm" onClick={() => release(call.id)}>
          <Undo2Icon aria-hidden="true" />
          {t("assistant.undo")}
        </Button>
      }
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-destructive/70 motion-reduce:hidden"
        style={{ transform: draining ? "scaleX(0)" : "scaleX(1)", transition: `transform ${undoWindow()}ms linear` }}
      />
    </ChangeRecord>
  );
}

/** What became of a change the person has decided. It only reads; Undo is its one action, while there is a way back. */
function Outcome({ call }: { call: ToolCall }) {
  const t = useT();
  const time = useTimeDisplay();
  const queryClient = useQueryClient();
  const { venueId, before, markUndone, retry, working, undecided, held } = useAssistantSession();
  const tables = useTables(venueId).data?.tables ?? [];
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const told = changePhase(call);
  // Sent through the staff API, and its answer is on the way.
  const phase = told === "pending" ? "queued" : told;
  const kind = changeKind(call);
  const back = undoneIds(call).length;
  const snapshot = before[call.id];
  const result = resultReservation(call);
  const setup = useSetupChange(call);
  const was = record(call.output?.before);
  const layout = isLayout(call) ? layoutOutcome(call.output) : null;
  const live = useLayouts(layout ? venueId : null).data;
  // Only the last change of the layouts can be taken back, and only it says who needs a table now.
  const latest = layout && (!live || live.version <= layout.view.version) ? layout.view : null;
  const who =
    snapshot?.guest.name ??
    result?.guestName ??
    text(record(call.output?.entry).guestName) ??
    text(call.input.guestName) ??
    text(record(call.output?.now).name) ??
    text(was.name) ??
    setup.subject;
  const title = changeTitle(call);

  const summary = (): string => {
    if (isLayout(call)) return layout ? layoutSentence(layout) : t("assistant.card.nothingChanges");
    switch (kind) {
      case "move":
      case "modify": {
        const rows = snapshot ? modifyRows(call, snapshot, tables) : [];
        const only = rows.length === 1 ? rows[0] : undefined;
        const moved = names(call.input.tables);
        if (kind === "move" && moved?.length) return t("assistant.done.movedTables", { tables: tableNames(moved, tables).join(", ") });
        if (only?.field === "tables" && Array.isArray(only.after)) return t("assistant.done.movedTables", { tables: only.after.join(", ") });
        if (only?.field === "time") return t("assistant.done.movedTime", { time: time(String(only.after)) });
        return t("assistant.done.updated");
      }
      case "create": {
        const at = result?.time ?? text(call.input.time);
        return at ? t("assistant.done.created", { time: time(at) }) : t("assistant.done.applied");
      }
      case "walkIn":
        return result?.tables.length ? t("assistant.done.walkInAt", { tables: result.tables.join(", ") }) : t("assistant.done.walkIn");
      case "waitlistSeat":
        return result?.tables.length
          ? t("assistant.done.waitlistSeatedAt", { tables: result.tables.join(", ") })
          : t("assistant.done.waitlistSeated");
      case "hoursSave":
      case "tableSave": {
        const added = call.output?.before === null;
        if (kind === "hoursSave") return t(added ? "setup.service.added" : "setup.service.updated");
        return t(added ? "setup.table.added" : "setup.table.updated");
      }
      default:
        return t(DONE[kind] ?? "assistant.done.applied", { count: changedCount(call) });
    }
  };

  /** What the person should know about a change that is in place, when there is something. */
  const afterwards = (): string | undefined => {
    if (back > 0) return t("assistant.undoSome", { done: back, total: changedCount(call) });
    const refused = refusedOnes(call);
    if (refused.length > 0) {
      const named = [...new Set(refused.map((row) => row.name ?? t("assistant.value.unnamed")))].join(", ");
      return t("assistant.card.someRefused", { count: refused.length, names: named });
    }
    const left = count(call.output?.reservationsStillBooked);
    if (left) return t("assistant.card.stillBooked", { count: left });
    const final = FINAL_NOTE[kind];
    return final && t(final);
  };

  /** Why the server did not make the change. */
  const refusal = (): string => {
    if (isLayout(call)) return layoutRefusal(call.output ?? {}, true);
    const code = text(call.output?.code);
    const holding = count(call.output?.reservations);
    const next = text(call.output?.nextDate);
    if (code === "table_in_use" && holding && next) return t("setup.tables.inUse", { count: holding, date: shortDate(next) });
    const own = code && REFUSED[code];
    return own ? t(own) : (code && apiErrorText(code)) || t("assistant.card.failed");
  };

  const undo = async () => {
    setUndoing(true);
    setUndoError(null);
    try {
      if (call.name === "changeManyReservations") {
        const ids = await undoMany(venueId, call);
        markUndone(call.id, ids.length < changedCount(call) ? ids : undefined);
        if (ids.length === 0) setUndoError(t("assistant.undoFailed"));
      } else if (layout) {
        await api.undoLayouts(venueId, layout.view.version);
        markUndone(call.id);
      } else {
        await undoChange(venueId, call, snapshot);
        markUndone(call.id);
      }
    } catch (err) {
      const tooLate = kind === "waitlistSeat" && isApiError(err, "invalid_transition");
      const by = layout && err instanceof ApiError && err.code === "layouts_changed" ? text(err.details?.by) : undefined;
      if (by) setUndoError(t("assistant.layout.undoChanged", { name: by }));
      else setUndoError(tooLate ? t("waitlist.unseatTooLate") : errorMessage(err, t("assistant.undoFailed")));
    } finally {
      setUndoing(false);
      void refreshVenueData(queryClient, venueId);
    }
  };

  if (phase === "queued") {
    // Approved, and waiting: for the rest of the step to be decided, for a held cancellation, or for the server.
    const stalled = !working && undecided === 0 && held.length === 0;
    if (stalled) {
      return (
        <ChangeRecord
          tone="warning"
          icon={CircleSlashIcon}
          status={t("assistant.status.notFinished")}
          title={title}
          who={who}
          note={t("assistant.card.notFinished")}
          action={
            <Button variant="outline" size="sm" onClick={retry}>
              {t("common.tryAgain")}
            </Button>
          }
        />
      );
    }
    return (
      <ChangeRecord
        tone="muted"
        icon={LoaderCircleIcon}
        spin
        status={working ? t("assistant.status.applying") : t("assistant.status.queued")}
        title={title}
        who={who}
        note={working ? undefined : undecided > 0 ? t("assistant.card.queued") : t("assistant.card.queuedWithHold")}
      />
    );
  }

  if (phase === "unknown") {
    return (
      <ChangeRecord
        tone="warning"
        icon={CircleSlashIcon}
        status={t("assistant.status.notFinished")}
        title={title}
        who={who}
        note={t("assistant.card.outcomeUnknown")}
      />
    );
  }

  if (phase === "dismissed") {
    return <ChangeRecord tone="muted" icon={CircleSlashIcon} status={t("assistant.status.dismissed")} title={title} who={who} quiet />;
  }

  if (phase === "failed") {
    return (
      <ChangeRecord
        tone="danger"
        icon={CircleXIcon}
        status={t("assistant.status.failed")}
        title={title}
        who={who}
        note={refusal()}
        alert
      />
    );
  }

  if (phase === "undone") {
    return <ChangeRecord tone="muted" icon={Undo2Icon} status={t("assistant.status.undone")} title={summary()} who={who} struck quiet />;
  }

  const done = (
    <ChangeRecord
      tone="success"
      icon={CircleCheckIcon}
      status={t("assistant.status.applied")}
      title={summary()}
      who={who}
      note={undoError ?? afterwards()}
      alert={Boolean(undoError)}
      action={
        (layout ? latest?.undo : canUndo(call, snapshot)) ? (
          <Button variant="outline" size="sm" disabled={undoing} onClick={() => void undo()}>
            <Undo2Icon aria-hidden="true" />
            {undoing ? t("assistant.undoing") : t("assistant.undo")}
          </Button>
        ) : undefined
      }
    />
  );
  // What is on the server now: parties that were given a table since are no longer counted.
  const needTable = latest ? (live?.version === latest.version ? live : latest).needTable : [];
  return (
    <div className="space-y-2">
      {done}
      {needTable.length > 0 && <FindTables days={needTable} />}
    </div>
  );
}

type Tone = "success" | "danger" | "warning" | "muted";

const EDGE: Record<Tone, string> = {
  success: "before:bg-success",
  danger: "before:bg-destructive",
  warning: "before:bg-warning",
  muted: "before:bg-border",
};

/**
 * The record of a decided change. Its state is said three ways, so it cannot be misread: in words (the label),
 * by its icon, and by its colour (the label and the edge of the record).
 */
function ChangeRecord({
  tone,
  icon: Icon,
  spin = false,
  status,
  title,
  who,
  note,
  action,
  alert = false,
  struck = false,
  quiet = false,
  children,
}: {
  tone: Tone;
  icon: ComponentType<{ className?: string }>;
  spin?: boolean;
  /** The state in words: "Applied", "Not applied · dismissed", "Couldn't apply"… */
  status: string;
  title: string;
  who?: string;
  note?: string;
  action?: ReactNode;
  alert?: boolean;
  struck?: boolean;
  /** A change that is not in place (dismissed, undone) steps back, so the applied ones stand out. */
  quiet?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-change-record={tone}
      className={cn(
        "relative flex items-center gap-3 overflow-hidden rounded-xl border py-2 pr-2.5 pl-4 text-sm",
        "before:absolute before:inset-y-0 before:left-0 before:w-1",
        EDGE[tone],
        quiet ? "bg-muted/40" : "bg-card",
      )}
    >
      <div className="min-w-0 flex-1">
        <Pill tone={tone} className="gap-1">
          <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", spin && "animate-spin")} />
          {status}
        </Pill>
        <p className="mt-1 break-words">
          <span className={cn("font-medium", quiet && "text-muted-foreground", struck && "line-through")}>{title}</span>
          {who && <span className="text-muted-foreground">{` · ${who}`}</span>}
        </p>
        {note && (
          <p role={alert ? "alert" : undefined} className={cn("mt-0.5 text-xs", alert ? "text-destructive" : "text-muted-foreground")}>
            {note}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {children}
    </div>
  );
}
