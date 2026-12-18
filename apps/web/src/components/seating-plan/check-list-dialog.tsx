import { useEffect, useId, useState } from "react";
import { cn } from "cn";
import { FieldMessage, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { TakesFocus } from "@/components/takes-focus";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT, type MessageKey } from "@/i18n";
import { longDate, todayIso } from "@/lib/date";
import { validDate } from "@/lib/url-state";
import { listParties, listRows, missingIn, type GuestList, type ListField, type ListRow } from "@/lib/guest-list";
import { bookingMinutes } from "@/lib/planning-conflicts";
import { minutesOf, type NewParty } from "@/lib/seating-draft";
import { ArrivalField } from "./arrival-field";
import { tablesToChoose } from "./day-room";
import { StayField } from "./stay-field";
import type { PlanState } from "./use-plan";
import { useTimeDisplay } from "@/lib/time-format";
import { stayText } from "./stay-text";
import type { PlanWords } from "./words";

const FIELD: Record<ListField, MessageKey> = {
  name: "seating.list.field.name",
  guests: "seating.list.field.guests",
  time: "seating.list.field.time",
  tableNames: "seating.list.field.table",
  stayMinutes: "seating.list.field.stay",
  note: "seating.list.field.note",
};

/** The list names another day than the one being planned. */
function OtherDayAlert({ otherDay, date, onChangeDay }: { otherDay: string; date: string; onChangeDay: (date: string) => void }) {
  const t = useT();
  return (
    <InlineAlert
      tone="warning"
      title={t("seating.list.otherDay", { date: longDate(otherDay) })}
      action={
        otherDay >= todayIso() && (
          <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={() => onChangeDay(otherDay)}>
            {t("seating.list.changeDay")}
          </Button>
        )
      }
    >
      {t("seating.list.otherDayReason", { date: longDate(date) })}
    </InlineAlert>
  );
}

/** The lines of the list that held no party, so a person can tell nothing was lost. */
function SkippedLines({ lines }: { lines: string[] }) {
  const t = useT();
  return (
    <Collapsible className="text-sm">
      <CollapsibleTrigger className="min-h-11 cursor-pointer text-left font-medium">{t("seating.list.skipped", { count: lines.length })}</CollapsibleTrigger>
      <CollapsibleContent>
        {/* As they stood on the list, one under the other. */}
        <p className="break-words whitespace-pre-line text-muted-foreground">{lines.join("\n")}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The parties read from the list, which can be corrected before they are added. */
function useReadRows(list: GuestList, state: PlanState, id: string, onAdd: (parties: NewParty[]) => void) {
  const [rows, setRows] = useState(() => listRows(list, state.tables, state.rows));
  const [tried, setTried] = useState(false);
  const chosen = rows.filter((row) => row.include);

  const set = (key: string, value: Partial<ListRow>, settles?: ListField) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, ...value, check: row.check.filter((field) => field !== settles) } : row)));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    const unfinished = chosen.find((row) => missingIn(row).length > 0);
    if (unfinished) document.getElementById(`${id}-${unfinished.key}-${missingIn(unfinished)[0]}`)?.focus();
    else onAdd(listParties(rows));
  }

  return { rows, tried, chosen, set, submit };
}

/**
 * What the assistant read, before any of it is in the plan. A handwritten 7 can be read as a 1 and nothing can tell, so
 * each party stands beside its line of the list for a person to compare and correct.
 */
export function CheckListDialog({
  list,
  state,
  words,
  venueId,
  date,
  onAdd,
  onChangeDay,
  onClose,
}: {
  list: GuestList;
  state: PlanState;
  words: PlanWords;
  venueId: string;
  date: string;
  onAdd: (parties: NewParty[]) => void;
  /** Plan the day the list states instead. */
  onChangeDay: (date: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const { rows, tried, chosen, set, submit } = useReadRows(list, state, id, onAdd);
  const otherDay = list.date && validDate(list.date) && list.date !== date ? list.date : null;
  // The parties the assistant was unsure of, as it first read them: the person's eye goes to these.
  const [marked] = useState(() => rows.filter((row) => row.check.length > 0 || missingIn(row).length > 0).map((row) => row.key));
  // When every party is marked, or none, each one is compared anyway.
  const someMarked = marked.length > 0 && rows.length > marked.length;
  const description = someMarked
    ? t("seating.list.checkSome", { count: marked.length, total: rows.length })
    : t("seating.list.checkDescription", { count: rows.length });
  useEffect(() => {
    const first = marked[0];
    if (first) document.getElementById(`${id}-${first}-row`)?.scrollIntoView({ block: "center" });
  }, [id, marked]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-4 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("seating.list.check", { date: longDate(date) })}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {otherDay && <OtherDayAlert otherDay={otherDay} date={date} onChangeDay={onChangeDay} />}
        <form noValidate onSubmit={submit} className="space-y-4">
          {/* Enter after correcting one cell is not "add all of them". */}
          <ul
            className="divide-y rounded-xl border"
            onKeyDown={(event) => event.key === "Enter" && event.target instanceof HTMLInputElement && event.preventDefault()}
          >
            {rows.map((row) => (
              <ReadRow
                key={row.key}
                id={`${id}-${row.key}`}
                row={row}
                tried={tried}
                state={state}
                words={words}
                venueId={venueId}
                date={date}
                onSet={(value, settles) => set(row.key, value, settles)}
              />
            ))}
          </ul>
          {list.skipped && list.skipped.length > 0 && <SkippedLines lines={list.skipped} />}
          {tried && chosen.length === 0 && <FieldMessage>{t("seating.list.noneChosen")}</FieldMessage>}
          <StickyFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit">
              {t("seating.list.submit", { count: chosen.length })}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type RowFieldsProps = {
  id: string;
  row: ListRow;
  tried: boolean;
  state: PlanState;
  words: PlanWords;
  venueId: string;
  date: string;
  onSet: (value: Partial<ListRow>, settles?: ListField) => void;
};

/** A field is marked when the assistant was unsure of it or it is still missing. */
const unsureClass = (row: ListRow, field: ListField) => (row.check.includes(field) || missingIn(row).some((one) => one === field) ? "border-warning" : "");

/** The name and the number of guests of one party read from the list. */
function NameAndGuests({ id, row, tried, onSet }: Pick<RowFieldsProps, "id" | "row" | "tried" | "onSet">) {
  const t = useT();
  return (
    <>
      <div className="space-y-1 max-sm:col-span-4">
        <Label htmlFor={`${id}-name`} className="text-xs">
          {t("seating.list.field.name")}
        </Label>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          maxLength={200}
          className={unsureClass(row, "name")}
          value={row.name}
          onChange={(event) => onSet({ name: event.target.value }, "name")}
        />
      </div>
      <div className="space-y-1 max-sm:col-span-2">
        <Label htmlFor={`${id}-guests`} className="text-xs">
          {t("seating.list.field.guests")}
        </Label>
        <Input
          id={`${id}-guests`}
          type="number"
          inputMode="numeric"
          min={1}
          className={unsureClass(row, "guests")}
          aria-invalid={(tried && missingIn(row).includes("guests")) || undefined}
          value={row.guests ?? ""}
          onChange={(event) => onSet({ guests: event.target.value === "" ? null : Number(event.target.value) }, "guests")}
        />
      </div>
    </>
  );
}

/** The time and the table of one party read from the list. */
function TimeAndTable({ id, row, state, words, venueId, date, onSet }: Omit<RowFieldsProps, "tried">) {
  const t = useT();
  const joined = row.tables.join(" ");
  return (
    <>
      <div className="space-y-1 max-sm:col-span-3">
        <Label htmlFor={`${id}-time`} className="text-xs">
          {t("seating.list.field.time")}
        </Label>
        <div className={cn("rounded-md", unsureClass(row, "time") && "ring-1 ring-warning")}>
          <ArrivalField
            id={`${id}-time`}
            label={t("seating.list.field.time")}
            venueId={venueId}
            date={date}
            value={row.time}
            onChange={(time) => onSet({ time }, "time")}
            className=""
          />
        </div>
      </div>
      <div className="space-y-1 max-sm:col-span-3">
        <Label htmlFor={`${id}-table`} className="text-xs">
          {t("seating.list.field.table")}
        </Label>
        <NativeSelect
          id={`${id}-table`}
          className={unsureClass(row, "tableNames")}
          value={joined}
          onChange={(event) => onSet({ tables: event.target.value ? [event.target.value] : [], unknownTables: [] }, "tableNames")}
        >
          <option value="">{t("seating.noTable")}</option>
          {row.tables.length > 1 && <option value={joined}>{words.at(row.tables)}</option>}
          {tablesToChoose(state.tables, row.time ? state.roomAt(minutesOf(row.time)) : state.dayTables, row.tables).map((table) => (
            <option key={table.id} value={table.id}>
              {table.name}
            </option>
          ))}
        </NativeSelect>
      </div>
    </>
  );
}

/** What is wrong with the party as read: a table nobody knows, a field still missing, a field the assistant was unsure of. */
function RowNotes({ row, tried }: { row: ListRow; tried: boolean }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const missing = missingIn(row);
  const needed = t(missing.length > 1 ? "seating.list.missingBoth" : `seating.list.missing.${missing[0] ?? "time"}`);
  return (
    <>
      {row.twiceAt !== null && (
        <p className="text-sm font-medium text-warning">
          {row.twiceAt ? t("seating.list.twice", { time: displayTime(row.twiceAt) }) : t("seating.list.twiceNoTime")}
        </p>
      )}
      {row.unknownTables.length > 0 && (
        <p className="text-sm font-medium text-warning">{t("seating.list.unknownTable", { tables: row.unknownTables.join(", ") })}</p>
      )}
      {missing.length > 0 && <FieldMessage tone={tried ? "error" : "warning"}>{needed}</FieldMessage>}
      {row.check.length > 0 && (
        <p className="text-sm font-medium text-warning">{t("seating.list.unsure", { fields: row.check.map((field) => t(FIELD[field])).join(", ") })}</p>
      )}
    </>
  );
}

/** How long the party stays and its note: said in a line, or open to change. */
function RowExtras({ id, row, state, more, onSet }: Pick<RowFieldsProps, "id" | "row" | "state" | "onSet"> & { more: boolean }) {
  const t = useT();
  const usual = bookingMinutes(state.turnTimes, row.guests ?? 1);
  const stay = row.stay === null ? "" : t("seating.stay", { time: stayText(row.stay, t) });
  const extras = [stay, row.note].filter(Boolean).join(" · ");
  if (!more) return extras ? <p className="text-sm break-words">{extras}</p> : null;
  return (
    <TakesFocus className="space-y-2.5">
      <StayField value={row.stay ?? usual} usual={usual} onChange={(next) => onSet({ stay: next === usual ? null : next }, "stayMinutes")} />
      <div className="space-y-1">
        <Label htmlFor={`${id}-note`} className="text-xs">
          {t("seating.list.field.note")}
        </Label>
        <Input
          id={`${id}-note`}
          maxLength={500}
          className={unsureClass(row, "note")}
          value={row.note}
          onChange={(event) => onSet({ note: event.target.value }, "note")}
        />
      </div>
    </TakesFocus>
  );
}

// TODO(a11y): the include checkbox sits in a label of size-9 (36px) with a negative margin, so the touch target on a
// phone is under the 44px the rest of the app uses (size-11), and a list of 40 parties is ticked one by one. Make it
// size-11 on phones.
function ReadRow(props: RowFieldsProps) {
  const { row, tried, onSet } = props;
  const t = useT();
  const [more, setMore] = useState(false);
  const label = row.name || row.asWritten;

  return (
    <li id={`${props.id}-row`} className="flex scroll-mt-4 gap-3 p-3.5">
      <label htmlFor={`${props.id}-include`} className="-m-2 flex size-9 shrink-0 cursor-pointer items-center justify-center">
        <Checkbox
          id={`${props.id}-include`}
          checked={row.include}
          aria-label={t("seating.list.include", { name: label })}
          onCheckedChange={(on) => onSet({ include: on === true })}
        />
      </label>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-sm break-words text-muted-foreground">{row.asWritten}</p>
          {row.include && !more && (
            <Button type="button" variant="ghost" size="sm" className="-my-2 shrink-0 max-sm:min-h-11 sm:-my-1.5" onClick={() => setMore(true)}>
              {t("seating.list.more")}
            </Button>
          )}
        </div>
        {row.known && <p className="text-sm font-medium">{t("seating.list.known")}</p>}
        {row.include && (
          <>
            <div className="grid grid-cols-6 gap-x-3 gap-y-2.5 sm:grid-cols-[minmax(0,1fr)_5rem_9rem_9rem]">
              <NameAndGuests id={props.id} row={row} tried={tried} onSet={onSet} />
              <TimeAndTable {...props} />
            </div>
            <RowNotes row={row} tried={tried} />
            <RowExtras id={props.id} row={row} state={props.state} more={more} onSet={onSet} />
          </>
        )}
      </div>
    </li>
  );
}
