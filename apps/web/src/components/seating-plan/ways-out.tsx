import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { TakesFocus } from "@/components/takes-focus";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { useT } from "@/i18n";
import type { PlanFix, PlanProblem } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";
import { useTwelveHour } from "@/lib/time-format";
import { isWaiting } from "./plan-problems";
import { WAY } from "./way-class";
import type { PlanWords } from "./words";


/** How a sentence under a party is coloured: red for a conflict, amber for a party that waits for a table. */
function toneOf(conflict: boolean, waiting: boolean): string {
  if (conflict) return "font-medium text-destructive";
  return waiting ? "font-medium text-warning" : "text-muted-foreground";
}

/** What is wrong, when the row does not already say it, and what can be done about it. */
export function Told({ text, conflict = false, waiting = false, children }: { text: string | null; conflict?: boolean; waiting?: boolean; children: React.ReactNode }) {
  // Under the party's name, which starts after the column of times: wider when they are written "6:30 PM".
  const twelveHour = useTwelveHour();
  return (
    <div className={cn("space-y-2 px-4 pb-3", twelveHour ? "sm:pl-[6.25rem]" : "sm:pl-[5.5rem]", conflict && "bg-danger-soft/50")}>
      {text && <p className={cn("text-sm", toneOf(conflict, waiting))}>{text}</p>}
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** Everything a way out changes, in one line: each party it touches, and each value as it is now and after. */
function changesLine(fix: PlanFix, words: PlanWords): string {
  return words
    .changes(fix)
    .map((party) => `${party.name}: ${party.changes.map((change) => `${change.what} ${change.before} → ${change.after}`).join(", ")}`)
    .join(" · ");
}

/**
 * One way out, as the app's choice row: what it does, and under it what it changes. The whole row is the button, so
 * everything it would change is read before the tap.
 */
function Way({ fix, row, words, disabled, onFix }: { fix: PlanFix; row: PlanRow; words: PlanWords; disabled: boolean; onFix: (fix: PlanFix) => void }) {
  const asked = words.askedFor(row.ref, fix.edits.find((edit) => refOf(edit) === row.ref)?.tables ?? []);
  return (
    <li>
      <ChoiceButton
        disabled={disabled}
        title={asked ? `${words.fix(fix, row.ref)} (${asked})` : words.fix(fix, row.ref)}
        hint={changesLine(fix, words)}
        onClick={() => onFix(fix)}
      />
    </li>
  );
}

/** The ways out of a problem: the smallest change first, the rest one tap away, and what taking one means. */
export function WaysOut({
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
  const way = (fix: PlanFix) => <Way key={JSON.stringify(fix)} {...{ fix, row, words, disabled, onFix }} />;
  return (
    <Told text={words.problem(problem)} conflict={!isWaiting(problem)} waiting={problem.kind === "table_unavailable"}>
      {!best && noWay && !addTable && <span className="text-sm text-muted-foreground">{t("seating.fix.none")}</span>}
      {best && (
        <div className="basis-full space-y-2">
          <p className="text-xs font-medium text-muted-foreground">{t("seating.fix.title")}</p>
          <ul className="space-y-2">
            {way(best)}
            {open && <TakesFocus className="contents">{others.map((fix) => way(fix))}</TakesFocus>}
          </ul>
          {others.length > 0 && !open && (
            <Button size="sm" variant="ghost" className={WAY} aria-expanded={false} onClick={() => setOpen(true)}>
              {t("seating.options", { count: others.length })}
              <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
            </Button>
          )}
          <p className="text-xs text-muted-foreground">{t("seating.fix.note")}</p>
        </div>
      )}
      {addTable && (
        <Button size="sm" variant="outline" className={WAY} onClick={addTable}>
          {t("seating.fix.addTable")}
        </Button>
      )}
    </Told>
  );
}
