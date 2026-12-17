import { useState } from "react";
import { ArrowRightIcon, ChevronDownIcon, PinIcon, TriangleAlertIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { PartySize } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { TakesFocus } from "@/components/takes-focus";
import { Button } from "@/components/ui/button";
import { AnimatedRow } from "@/components/ui/motion-list";
import { useT, type Translate } from "@/i18n";
import type { PlanFix, PlanProblem } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { isWaiting, type PlanMark } from "./plan-problems";
import { stayText } from "./stay-text";
import type { PlanWords } from "./words";

/** The value the plan gives, with the stored one before it when the plan changes it. */
function Value({ now, before, missing = false }: { now: string; before?: string; missing?: boolean }) {
  const t = useT();
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-x-1", missing && "font-medium text-warning")}>
      {before !== undefined && (
        <>
          <span aria-hidden="true" className="text-muted-foreground">
            {before}
          </span>
          <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </>
      )}
      <span className={cn("break-words", before !== undefined && "font-semibold")}>{now}</span>
      {before !== undefined && <span className="sr-only">({t("seating.was", { value: before })})</span>}
    </span>
  );
}

/** Where the party sits as the plan has it: its tables, or what is missing. */
function tablesNow(row: PlanRow, mark: PlanMark | undefined, words: PlanWords, t: Translate): string {
  if (row.tables.length) return words.at(row.tables);
  return mark === "waiting" ? t("seating.needsTable") : t("seating.noTable");
}

/** A party the plan joined from several: how many, so the name with dots between reads as people together. */
function Joined({ row }: { row: PlanRow }) {
  const t = useT();
  if (row.members.length === 0) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
      <UsersIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="break-words">{t("seating.joined", { count: row.members.length })}</span>
    </span>
  );
}

/** The values of the party, each with the stored one before it when the plan changes it. */
function PartyValues({ row, mark, words, overbooking }: { row: PlanRow; mark?: PlanMark; words: PlanWords; overbooking?: { guests: number; ceiling: number } }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { stored, changed } = row;
  const was = (field: PlanRow["changed"][number]) => stored !== null && changed.includes(field);
  const storedTables = stored?.tables ?? [];
  const before = storedTables.length ? words.at(storedTables) : t("seating.noTable");
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {(row.tables.length > 0 || row.elsewhere !== "gone") && (
        <Value now={tablesNow(row, mark, words, t)} before={was("tables") ? before : undefined} missing={row.tables.length === 0 && !overbooking} />
      )}
      <Joined row={row} />
      {row.stay > 0 && (
        <span className="text-muted-foreground">
          <Value
            now={was("stay") ? stayText(row.stay, t) : t("seating.stay", { time: stayText(row.stay, t) })}
            before={was("stay") ? t("seating.stay", { time: stayText(stored?.durationMinutes ?? 0, t) }) : undefined}
          />
        </span>
      )}
      {was("time") && <span className="text-muted-foreground">{t("seating.was", { value: displayTime(stored?.time ?? "") })}</span>}
      {was("partySize") && (
        <span className="text-muted-foreground">
          {t("seating.was", {
            value: t("common.guests", { count: stored?.partySize ?? 0 }),
          })}
        </span>
      )}
    </span>
  );
}

/** Who the party is and what the plan says about it. */
function PartyFacts({ row, mark, words, overbooking }: { row: PlanRow; mark?: PlanMark; words: PlanWords; overbooking?: { guests: number; ceiling: number } }) {
  const t = useT();
  return (
    <span className="min-w-0 space-y-1">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 font-semibold break-words">{words.name(row.ref)}</span>
        {row.partySize > 0 && <PartySize count={row.partySize} className="text-sm text-muted-foreground" />}
        {row.seated && <span className="text-xs text-muted-foreground">{t("common.status.seated")}</span>}
      </span>
      <PartyValues row={row} mark={mark} words={words} overbooking={overbooking} />
      {overbooking && row.tables.length === 0 && <span className="block text-sm text-muted-foreground">{t("seating.overbooking", overbooking)}</span>}
    </span>
  );
}

/** What stands out about the party at the end of its row: kept, changed, in conflict. */
function PartyFlags({ row, mark }: { row: PlanRow; mark?: PlanMark }) {
  const t = useT();
  const edited = !row.stored || row.changed.length > 0;
  return (
    <span className="flex items-center gap-2 pt-px">
      {row.pinned && (
        <>
          <PinIcon aria-hidden="true" className="size-4 text-tint" />
          <span className="sr-only">{t("seating.kept")}</span>
        </>
      )}
      {edited && <Pill tone="info">{row.stored ? t("seating.changed") : t("seating.new")}</Pill>}
      {mark === "conflict" && (
        <>
          <TriangleAlertIcon aria-hidden="true" className="size-4 text-destructive" />
          <span className="sr-only">{t("seating.hasConflict")}</span>
        </>
      )}
    </span>
  );
}

/** The booking was changed or removed by somebody else while the plan was open. */
function ElsewhereTold({ elsewhere, disabled, onKeep, onReset }: { elsewhere: "changed" | "gone"; disabled: boolean; onKeep: () => void; onReset: () => void }) {
  const t = useT();
  return (
    <Told conflict text={t(`seating.elsewhere.${elsewhere}`)}>
      {elsewhere === "changed" ? (
        <>
          <Button size="sm" variant="outline" className={WAY} disabled={disabled} onClick={onKeep}>
            {t("seating.elsewhere.keep")}
          </Button>
          <Button size="sm" variant="outline" className={WAY} disabled={disabled} onClick={onReset}>
            {t("seating.elsewhere.theirs")}
          </Button>
        </>
      ) : (
        <Button size="sm" variant="outline" className={WAY} disabled={disabled} onClick={onReset}>
          {t("seating.elsewhere.drop")}
        </Button>
      )}
    </Told>
  );
}

/**
 * One party of the plan: who, how many, where and for how long, with what the plan changes shown as old to new. A tap
 * opens everything that can be changed. What is wrong with it is said right under it, with the ways out as buttons.
 */
export function PartyRow({
  row,
  words,
  problems,
  mark,
  overbooking,
  disabled,
  onOpen,
  onFix,
  onKeep,
  onReset,
  onAddTable,
}: {
  row: PlanRow;
  words: PlanWords;
  /** The problems told under this party. */
  problems: PlanProblem[];
  /** It still needs a table, or it is part of a conflict told here or under another party. */
  mark?: PlanMark;
  overbooking?: { guests: number; ceiling: number };
  disabled: boolean;
  onOpen: () => void;
  onFix: (fix: PlanFix) => void;
  onKeep: () => void;
  onReset: () => void;
  /** The way to Settings, for the person who may add a table. */
  onAddTable?: () => void;
}) {
  const displayTime = useTimeDisplay();
  return (
    <AnimatedRow id={`plan-party-${row.ref}`} tabIndex={-1} className="scroll-mt-24 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        className={cn(
          "grid w-full grid-cols-[3.75rem_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/60 active:bg-accent focus-visible:bg-accent disabled:opacity-60",
          // The plan's own work is told apart at a glance by an edge in the colour of its pill: what saving would write.
          (!row.stored || row.changed.length > 0) && "shadow-[inset_3px_0_0_var(--info)]",
          mark === "waiting" && "shadow-[inset_3px_0_0_var(--warning)]",
          mark === "conflict" && "bg-danger-soft/50 shadow-[inset_3px_0_0_var(--destructive)]",
        )}
      >
        <span className="pt-px text-sm font-semibold tabular-nums">{displayTime(row.time)}</span>
        <PartyFacts row={row} mark={mark} words={words} overbooking={overbooking} />
        <PartyFlags row={row} mark={mark} />
      </button>

      {row.elsewhere && <ElsewhereTold elsewhere={row.elsewhere} disabled={disabled} onKeep={onKeep} onReset={onReset} />}
      {problems.map((problem) => (
        <WaysOut key={problem.kind + JSON.stringify(problem.parties)} {...{ row, words, problem, disabled, onFix, onAddTable }} />
      ))}
    </AnimatedRow>
  );
}

// A long way out wraps inside its button instead of running off a phone.
const WAY = "h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal sm:min-h-8";

/** How a sentence under a party is coloured: red for a conflict, amber for a party that waits for a table. */
function toneOf(conflict: boolean, waiting: boolean): string {
  if (conflict) return "font-medium text-destructive";
  return waiting ? "font-medium text-warning" : "text-muted-foreground";
}

/** What is wrong, when the row does not already say it, and what can be done about it. */
function Told({ text, conflict = false, waiting = false, children }: { text: string | null; conflict?: boolean; waiting?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-2 px-4 pb-3 sm:pl-[5.5rem]", conflict && "bg-danger-soft/50")}>
      {text && <p className={cn("text-sm", toneOf(conflict, waiting))}>{text}</p>}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** The smallest change that solves it, as one button. The rest wait behind a second one, so there is one thing to decide. */
function WaysOut({
  row,
  words,
  problem,
  disabled,
  onFix,
  onAddTable,
}: {
  row: PlanRow;
  words: PlanWords;
  problem: PlanProblem;
  disabled: boolean;
  onFix: (fix: PlanFix) => void;
  onAddTable?: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [best, ...others] = problem.fixes;
  // Another time, or another party, changes nothing when the booking itself is not possible: the reason says it all.
  const noWay = problem.kind !== "not_bookable";
  const addTable = problem.kind === "not_enough_seats" ? onAddTable : undefined;
  const way = (fix: PlanFix, first = false) => {
    const asked = words.askedFor(row.ref, fix.edits.find((edit) => refOf(edit) === row.ref)?.tables ?? []);
    return (
      <Button
        key={JSON.stringify(fix)}
        size="sm"
        variant={first ? "secondary" : "outline"}
        className={WAY}
        disabled={disabled}
        onClick={() => onFix(fix)}
      >
        <span>
          {words.fix(fix, row.ref)}
          {asked && " "}
          {asked && <span className="font-normal text-muted-foreground">({asked})</span>}
        </span>
      </Button>
    );
  };
  return (
    <Told text={words.problem(problem)} conflict={!isWaiting(problem)} waiting={problem.kind === "table_unavailable"}>
      {best ? way(best, true) : noWay && !addTable && <span className="text-sm text-muted-foreground">{t("seating.fix.none")}</span>}
      {others.length > 0 && !open && (
        <Button size="sm" variant="ghost" className={WAY} aria-expanded={false} onClick={() => setOpen(true)}>
          {t("seating.options", { count: others.length })}
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      )}
      {open && <TakesFocus className="flex basis-full flex-wrap items-center gap-2">{others.map((fix) => way(fix))}</TakesFocus>}
      {addTable && (
        <Button size="sm" variant="outline" className={WAY} onClick={addTable}>
          {t("seating.fix.addTable")}
        </Button>
      )}
    </Told>
  );
}
