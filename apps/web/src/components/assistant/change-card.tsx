import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArmchairIcon,
  ArrowRightIcon,
  ArrowRightLeftIcon,
  BanIcon,
  CalendarPlusIcon,
  CheckCheckIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  CircleXIcon,
  ListPlusIcon,
  LoaderCircleIcon,
  PencilLineIcon,
  RotateCcwIcon,
  Undo2Icon,
  UserPlusIcon,
  UserXIcon,
} from "lucide-react";
import { cn } from "cn";
import { StatusBadge } from "@/components/agenda/status-badge";
import { Button } from "@/components/ui/button";
import { useTables } from "@/hooks/use-tables";
import { useWaitlist } from "@/hooks/use-waitlist";
import { useT } from "@/i18n";
import { api, type Reservation, type Table } from "@/lib/api";
import { refreshVenueData } from "@/lib/assistant-api";
import { apiErrorText, errorMessage } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import {
  canUndo,
  changeKind,
  changePhase,
  count,
  KIND_TITLE,
  modifyRows,
  names,
  reservationIdOf,
  resultReservation,
  shortDate,
  tableNames,
  text,
  undoChange,
  type ChangeKind,
  type ModifyRow,
  type ToolCall,
} from "./changes";
import { useAssistantSession } from "./session";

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
  unknown: PencilLineIcon,
};

/** One change the assistant proposes: a preview to approve, then a one-line record of what became of it. */
export function ChangeCard({ call }: { call: ToolCall }) {
  const phase = changePhase(call);
  if (phase === "draft") return null;
  return phase === "pending" ? <Preview call={call} /> : <Outcome call={call} />;
}

function Preview({ call }: { call: ToolCall }) {
  const t = useT();
  const { venueId, remember, decide, working } = useAssistantSession();
  const kind = changeKind(call);
  const Icon = KIND_ICON[kind];
  const destructive = kind === "cancel";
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

  const waiting = Boolean(reservationId) && reservation.isPending;
  const missing = Boolean(reservationId) && reservation.isError && !reservation.data;
  const headingId = `assistant-change-${call.id}`;

  return (
    <section
      data-pending-change
      aria-labelledby={headingId}
      className={cn("overflow-hidden rounded-xl border bg-card shadow-xs", destructive && "border-destructive/40")}
    >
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
          <h3 id={headingId} className={cn("text-sm leading-5 font-semibold", destructive && "text-destructive")}>
            {t(KIND_TITLE[kind])}
          </h3>
          <p className="text-xs text-muted-foreground">{t("assistant.card.needsApproval")}</p>
        </div>
      </div>

      <div className="px-3.5 pt-2.5 pb-3 text-sm">
        {waiting ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
            {t("assistant.card.loading")}
          </p>
        ) : missing ? (
          <p role="alert" className="text-destructive">
            {errorMessage(reservation.error, t("assistant.card.loadFailed"))}
          </p>
        ) : (
          <Details call={call} kind={kind} reservation={reservation.data} tables={tables} />
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t bg-muted/40 px-3.5 py-2.5">
        <Button variant="secondary" size="sm" disabled={working} onClick={() => decide([call], false)}>
          {t("assistant.dismiss")}
        </Button>
        <Button
          variant={destructive ? "destructive" : "default"}
          size="sm"
          disabled={working || waiting || missing}
          onClick={() => decide([call], true)}
        >
          {t("assistant.apply")}
        </Button>
      </div>
    </section>
  );
}

function Details({ call, kind, reservation, tables }: { call: ToolCall; kind: ChangeKind; reservation?: Reservation; tables: Table[] }) {
  const t = useT();
  const time = useTimeDisplay();
  const { venueId, today } = useAssistantSession();
  const waitlist = useWaitlist(kind === "waitlistSeat" ? venueId : null);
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
        {kind === "cancel" && <p className="mt-2 text-xs font-medium text-destructive">{t("assistant.card.cannotUndo")}</p>}
      </>
    );
  }

  if (kind === "waitlistSeat") {
    const entry = waitlist.data?.entries.find((item) => item.id === text(call.input.entryId));
    return (
      <dl className="space-y-1.5">
        <Row label={t("assistant.field.guest")}>
          {entry?.guestName || <span className="text-muted-foreground">{t("assistant.value.unnamed")}</span>}
        </Row>
        {entry && <Row label={t("assistant.field.party")}>{t("common.guests", { count: entry.partySize })}</Row>}
        <Row label={t("assistant.field.tables")}>{auto}</Row>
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

/** Who a change is about: the guest, the size of the party and when. */
function Who({ name, partySize, time, date }: { name?: string; partySize: number; time: string; date?: string }) {
  const t = useT();
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="min-w-0 font-medium break-words">{name || t("assistant.value.unnamed")}</span>
      <span className="text-muted-foreground">
        {t("common.partyOf", { count: partySize })}
        {" · "}
        {date ? `${date}, ${time}` : time}
      </span>
    </p>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

/** A value before and after the change. The arrow is for the eye; a screen reader hears the sentence instead. */
function Shift({ before, after, spoken }: { before: ReactNode; after: ReactNode; spoken?: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden={spoken ? true : undefined} className="contents">
        <span className="text-muted-foreground">{before}</span>
        <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="font-semibold">{after}</span>
      </span>
      {spoken && <span className="sr-only">{spoken}</span>}
    </span>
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

/** What became of a change the person has decided: one line, with Undo while the engine can still take it back. */
function Outcome({ call }: { call: ToolCall }) {
  const t = useT();
  const time = useTimeDisplay();
  const queryClient = useQueryClient();
  const { venueId, before, markUndone, retry, working, undecided } = useAssistantSession();
  const tables = useTables(venueId).data?.tables ?? [];
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const phase = changePhase(call);
  const kind = changeKind(call);
  const snapshot = before[call.id];
  const result = resultReservation(call);
  const who = snapshot?.guest.name ?? result?.guestName ?? text(call.input.guestName);
  const title = t(KIND_TITLE[kind]);

  const summary = (): string => {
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
      case "seat":
        return t("assistant.done.seated");
      case "finish":
        return t("assistant.done.finished");
      case "noShow":
        return t("assistant.done.noShow");
      case "rebook":
        return t("assistant.done.rebooked");
      case "cancel":
        return t("assistant.done.cancelled");
      case "create": {
        const at = result?.time ?? text(call.input.time);
        return at ? t("assistant.done.created", { time: time(at) }) : t("assistant.done.applied");
      }
      case "walkIn":
        return t("assistant.done.walkIn");
      case "waitlistAdd":
        return t("assistant.done.waitlistAdded");
      case "waitlistSeat":
        return t("assistant.done.waitlistSeated");
      default:
        return t("assistant.done.applied");
    }
  };

  const undo = async () => {
    setUndoing(true);
    setUndoError(null);
    try {
      await undoChange(venueId, call, snapshot);
      markUndone(call.id);
    } catch (err) {
      setUndoError(errorMessage(err, t("assistant.undoFailed")));
    } finally {
      setUndoing(false);
      void refreshVenueData(queryClient, venueId);
    }
  };

  if (phase === "queued") {
    const stalled = !working && undecided === 0;
    return (
      <Line
        tone="muted"
        icon={stalled ? CircleSlashIcon : LoaderCircleIcon}
        spin={!stalled && working}
        title={title}
        who={who}
        note={stalled ? t("assistant.card.notFinished") : working ? t("assistant.card.applying") : t("assistant.card.queued")}
        action={
          stalled ? (
            <Button variant="outline" size="xs" onClick={retry}>
              {t("common.tryAgain")}
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (phase === "dismissed") {
    return <Line tone="muted" icon={CircleSlashIcon} title={title} who={who} note={t("assistant.card.dismissed")} />;
  }

  if (phase === "failed") {
    const code = text(call.output?.code);
    return (
      <Line
        tone="danger"
        icon={CircleXIcon}
        title={title}
        who={who}
        note={(code && apiErrorText(code)) || t("assistant.card.failed")}
        alert
      />
    );
  }

  if (phase === "undone") {
    return <Line tone="muted" icon={Undo2Icon} title={summary()} who={who} note={t("assistant.undone")} struck />;
  }

  return (
    <Line
      tone="success"
      icon={CircleCheckIcon}
      title={summary()}
      who={who}
      note={undoError ?? (kind === "cancel" ? t("assistant.card.cannotUndo") : undefined)}
      alert={Boolean(undoError)}
      action={
        canUndo(call, snapshot) ? (
          <Button variant="outline" size="xs" disabled={undoing} onClick={() => void undo()}>
            <Undo2Icon aria-hidden="true" />
            {undoing ? t("assistant.undoing") : t("assistant.undo")}
          </Button>
        ) : undefined
      }
    />
  );
}

function Line({
  tone,
  icon: Icon,
  spin = false,
  title,
  who,
  note,
  action,
  alert = false,
  struck = false,
}: {
  tone: "success" | "danger" | "muted";
  icon: ComponentType<{ className?: string }>;
  spin?: boolean;
  title: string;
  who?: string;
  note?: string;
  action?: ReactNode;
  alert?: boolean;
  struck?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3 py-2 text-sm",
        tone === "success" && "border-success/25 bg-success-soft/60",
        tone === "danger" && "border-destructive/30 bg-danger-soft/60",
        tone === "muted" && "bg-muted/50",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "success" && "text-success",
          tone === "danger" && "text-destructive",
          tone === "muted" && "text-muted-foreground",
          spin && "animate-spin",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="break-words">
          <span className={cn("font-medium", tone === "muted" && "text-muted-foreground", struck && "line-through")}>{title}</span>
          {who && <span className="text-muted-foreground">{` · ${who}`}</span>}
        </p>
        {note && (
          <p role={alert ? "alert" : undefined} className={cn("text-xs", alert ? "text-destructive" : "text-muted-foreground")}>
            {note}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
