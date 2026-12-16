import { MailIcon } from "lucide-react";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { mailedRows } from "@/lib/seating-draft";
import type { PlanState } from "./use-plan";
import type { PlanWords } from "./words";

/** The last look before the plan is real: how much changes, for whom, and which guests will hear about it. */
export function ReviewDialog({ state, words, onApply, onClose }: { state: PlanState; words: PlanWords; onApply: () => void; onClose: () => void }) {
  const t = useT();
  const { changed, fresh } = state;
  const problemCount = state.waiting + state.conflicts;
  const emails = mailedRows(changed, state.sendsEmail);
  const groups = [
    {
      key: "seating.review.new" as const,
      rows: changed.filter((row) => !row.stored),
    },
    ...(["tables", "stay", "partySize", "time"] as const).map((field) => ({
      key: `seating.review.${field}` as const,
      rows: changed.filter((row) => row.stored && row.changed.includes(field)),
    })),
  ].filter((group) => group.rows.length > 0);
  const namesOf = (rows: typeof changed) => rows.map((row) => words.name(row.ref)).join(", ");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("seating.review.title")}</DialogTitle>
          <DialogDescription>{t("seating.changes", { count: changed.length })}</DialogDescription>
        </DialogHeader>
        <dl className="divide-y rounded-xl border text-sm">
          {groups.map(({ key, rows }) => (
            <div key={key} className="px-3.5 py-2.5">
              <dt className="font-semibold">{t(key, { count: rows.length })}</dt>
              <dd className="mt-0.5 break-words text-muted-foreground">{namesOf(rows)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex items-start gap-3 text-sm" data-testid="plan-emails">
          <MailIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {emails.length ? (
            <p className="min-w-0 break-words">
              <span className="font-semibold">{t("seating.review.emails", { count: emails.length })}</span>: {namesOf(emails)}
            </p>
          ) : (
            <p className="text-muted-foreground">{t("seating.review.noEmails")}</p>
          )}
        </div>
        {fresh && problemCount > 0 && <InlineAlert>{t("seating.review.blocked", { count: problemCount })}</InlineAlert>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("seating.review.back")}
          </Button>
          <Button type="button" disabled={!fresh || problemCount > 0} onClick={onApply}>
            {fresh ? t("seating.apply") : t("seating.checking")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
