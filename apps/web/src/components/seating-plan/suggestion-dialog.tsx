import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { PlanAnswer, PlanFix } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import type { PlanWords } from "./words";

/** What a suggestion would do to the plan as it stands. */
export function readSuggestion(answer: PlanAnswer, rows: PlanRow[]) {
  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const moves = answer.parties.flatMap((party) => {
    const row = byRef.get(refOf(party));
    return row && party.moved ? [{ row, tables: party.tables }] : [];
  });
  return {
    moves,
    moved: moves.filter(({ row }) => row.tables.length > 0).length,
    seated: moves.filter(({ row }) => row.tables.length === 0).length,
    without: answer.parties.flatMap((party) => {
      const row = byRef.get(refOf(party));
      return row && party.tables.length === 0 ? [row] : [];
    }),
    complete: answer.suggestion?.complete ?? true,
    edits: moves.map(({ row, tables }): PlanFix["edits"][number] => (row.stored ? { id: row.ref, tables } : { clientId: row.ref, tables })),
  };
}

export type Suggestion = ReturnType<typeof readSuggestion>;

/** The suggestion before it is in the plan: who would sit where, and who still would not. */
export function SuggestionDialog({
  suggestion,
  words,
  onUse,
  onClose,
}: {
  suggestion: Suggestion;
  words: PlanWords;
  onUse: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { moves, moved, seated, without, complete } = suggestion;
  const counts = [
    moved > 0 && t("seating.suggestion.move", { count: moved }),
    seated > 0 && t("seating.suggestion.seat", { count: seated }),
    without.length > 0 && t("seating.suggestion.without", { count: without.length }),
  ].filter(Boolean);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("seating.suggestion.title")}</DialogTitle>
          <DialogDescription>
            {moves.length ? counts.join(" · ") : without.length ? t("seating.suggestion.noneLeft") : t("seating.suggestion.none")}
          </DialogDescription>
        </DialogHeader>
        {moves.length > 0 && (
          <ul className="divide-y rounded-xl border text-sm" aria-label={t("seating.suggestion.title")}>
            {moves.map(({ row, tables }) => (
              <li key={row.ref} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5">
                <span className="min-w-0 break-words">
                  <span className="text-muted-foreground tabular-nums">{displayTime(row.time)}</span>{" "}
                  <span className="font-medium">{words.name(row.ref)}</span>
                </span>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">{row.tables.length ? words.at(row.tables) : t("seating.noTable")}</span>
                  <ArrowRightIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <span className="font-semibold">{words.at(tables)}</span>
                  {words.askedFor(row.ref, tables) && <span className="text-muted-foreground">({words.askedFor(row.ref, tables)})</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {without.length > 0 && moves.length > 0 && (
          <p className="text-sm font-medium text-warning">
            {t("seating.suggestion.withoutNames", { count: without.length, names: without.map((row) => words.name(row.ref)).join(", ") })}
          </p>
        )}
        {!complete && <p className="text-sm text-muted-foreground">{t("seating.suggestion.partial")}</p>}
        <DialogFooter>
          {moves.length > 0 ? (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("seating.suggestion.notNow")}
              </Button>
              <Button type="button" onClick={onUse}>
                {t("seating.suggestion.use")}
              </Button>
            </>
          ) : (
            <Button type="button" onClick={onClose}>
              {t("common.done")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
