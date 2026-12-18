import { ClockAlertIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import type { CanvasTable, TableTone } from "./canvas-model";
import { TONE_TAG, TONE_TEXT } from "./canvas-styles";
import type { TableFacts } from "./table-facts";
import { nameTagTime } from "./table-label";
import { useCompactTime } from "./use-compact-time";

/** Late and over time also carry a mark, so they are not told apart by colour alone. */
function ClockMark({ tone }: { tone: TableTone }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute top-0.5 right-0.5 z-[2] flex size-[18px] items-center justify-center rounded-full border bg-card shadow-sm",
        TONE_TAG[tone],
        TONE_TEXT[tone],
      )}
    >
      <ClockAlertIcon className="size-3" strokeWidth={2.5} />
    </span>
  );
}

// TODO(phone): The guest name tag is 11px and its time 10px; the layout tag below (closed, joined) is 10px. This is who
// holds a table and until when, and it is under the 12px floor on a phone.
/** Who holds the table and until when, in words, under the table where there is room to read it. */
function NameTag({ table, facts }: { table: CanvasTable; facts: TableFacts }) {
  const tr = useT();
  const compactTime = useCompactTime();
  return (
    <span
      data-testid="floor-name-tag"
      aria-hidden="true"
      className={cn(
        "animate-in fade-in-0 zoom-in-96 duration-base ease-enter absolute left-1/2 top-full z-[2] -mt-2.5 flex max-w-[8.5rem] -translate-x-1/2 flex-col items-center rounded-lg border bg-card px-2 py-0.5 text-center leading-tight text-card-foreground shadow-sm",
        TONE_TAG[facts.tone],
      )}
    >
      {table.occupied && table.guestName && <span className="max-w-full truncate text-[11px] font-semibold">{table.guestName}</span>}
      <span className={cn("text-[10px] font-medium whitespace-nowrap tabular-nums", TONE_TEXT[facts.tone])}>
        {nameTagTime(table, facts, { tr, compactTime })}
      </span>
    </span>
  );
}

/** Closed or joined, said in words under the table, because a faded table and a band alone are easy to miss. */
function LayoutTag({ table, closed }: { table: CanvasTable; closed: boolean }) {
  const tr = useT();
  return (
    <span
      aria-hidden="true"
      className="absolute left-1/2 top-full z-[2] -mt-2.5 -translate-x-1/2 rounded-lg border bg-card px-2 py-0.5 text-[10px] leading-tight font-medium whitespace-nowrap text-muted-foreground shadow-sm"
    >
      {closed ? tr("layouts.edit.closed") : tr("layouts.edit.joinedTag", { count: table.joined?.seats ?? 0 })}
    </span>
  );
}

/** A free table that cannot take a full booking before the next party says when that party is due. */
const showsNext = (table: CanvasTable) => Boolean(table.next) && table.bookable === false && !table.closed && !table.joined;

/** The marks on and under a table: late or over time, who holds it, and how the floor layout leaves it. */
export function TableMarks({ table, facts, view }: { table: CanvasTable; facts: TableFacts; view: boolean }) {
  const late = facts.tone === "late" || facts.tone === "overdue";
  const joinedHead = table.joined?.tables[0] === table.id && !table.occupied;
  return (
    <>
      {view && late && <ClockMark tone={facts.tone} />}
      {view && (table.occupied || showsNext(table)) && <NameTag table={table} facts={facts} />}
      {(facts.closedHere || joinedHead) && <LayoutTag table={table} closed={facts.closedHere} />}
    </>
  );
}
