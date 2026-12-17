import { StatusBadge } from "@/components/agenda/status-badge";
import { useT } from "@/i18n";
import type { Reservation, Table, WaitlistEntry } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { Row, Shift, Who } from "./change-rows";
import { count, modifyRows, names, shortDate, tableNames, text, type ChangeKind, type ModifyRow, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

interface DetailsProps {
  call: ToolCall;
  kind: ChangeKind;
  reservation?: Reservation;
  entry?: WaitlistEntry;
  tables: Table[];
}

/** What is not set by the change is left to the restaurant, and said so. */
function Auto() {
  const t = useT();
  return <span className="text-muted-foreground">{t("assistant.value.autoTables")}</span>;
}

function Unnamed() {
  const t = useT();
  return <span className="text-muted-foreground">{t("assistant.value.unnamed")}</span>;
}

/** A change of a reservation that exists: who it is about, and each thing that changes. */
function ReservationDetails({ call, kind, reservation, tables }: { call: ToolCall; kind: ChangeKind; reservation: Reservation; tables: Table[] }) {
  const t = useT();
  const time = useTimeDisplay();
  const { today } = useAssistantSession();
  const edits = kind === "modify" || kind === "move";
  const rows = edits ? modifyRows(call, reservation, tables) : [];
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
      {edits && rows.length === 0 && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.nothingChanges")}</p>}
      {kind === "finish" && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.freesTable")}</p>}
    </>
  );
}

/** A change of a waitlist entry. */
function EntryDetails({ kind, entry }: { kind: ChangeKind; entry: WaitlistEntry }) {
  const t = useT();
  const { today } = useAssistantSession();
  return (
    <dl className="space-y-1.5">
      <Row label={t("assistant.field.guest")}>{entry.guestName || <Unnamed />}</Row>
      {entry.date && entry.date !== today && <Row label={t("assistant.field.date")}>{shortDate(entry.date)}</Row>}
      <Row label={t("assistant.field.party")}>{t("common.guests", { count: entry.partySize })}</Row>
      {kind === "waitlistSeat" && <Row label={t("assistant.field.tables")}><Auto /></Row>}
    </dl>
  );
}

/** A reservation or an entry that does not exist yet: what the change would put in it. */
function NewDetails({ call, kind, tables }: { call: ToolCall; kind: ChangeKind; tables: Table[] }) {
  const t = useT();
  const time = useTimeDisplay();
  const picked = names(call.input.tables);
  const party = count(call.input.partySize);
  const date = text(call.input.date);
  const at = text(call.input.time);
  const note = text(call.input.note);
  return (
    <dl className="space-y-1.5">
      <Row label={t("assistant.field.guest")}>{text(call.input.guestName) ?? <Unnamed />}</Row>
      {date && <Row label={t("assistant.field.date")}>{shortDate(date)}</Row>}
      {at && <Row label={t("assistant.field.time")}>{time(at)}</Row>}
      {kind === "walkIn" && <Row label={t("assistant.field.time")}>{t("assistant.value.now")}</Row>}
      {party !== undefined && <Row label={t("assistant.field.party")}>{t("common.guests", { count: party })}</Row>}
      {kind !== "waitlistAdd" && (
        <Row label={t("assistant.field.tables")}>{picked?.length ? tableNames(picked, tables).join(", ") : <Auto />}</Row>
      )}
      {note && <Row label={t("assistant.field.note")}>{note}</Row>}
    </dl>
  );
}

export function Details({ call, kind, reservation, entry, tables }: DetailsProps) {
  if (reservation) return <ReservationDetails call={call} kind={kind} reservation={reservation} tables={tables} />;
  if (entry) return <EntryDetails kind={kind} entry={entry} />;
  return <NewDetails call={call} kind={kind} tables={tables} />;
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
