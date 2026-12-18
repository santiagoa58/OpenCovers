import { MailIcon } from "lucide-react";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { mailedRows, replacedBy } from "@/lib/seating-draft";
import type { PlanState } from "./use-plan";
import type { PlanWords } from "./words";

/** The last look before the plan is real: how much changes, for whom, and which guests will hear about it. */
export function ReviewDialog({
  state,
  words,
  date,
  left,
  onApply,
  onClose,
}: {
  state: PlanState;
  date: string;
  words: PlanWords;
  /** Parties with something to settle first. */
  left: number;
  onApply: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { changed, fresh } = state;
  // A party that only waits for a table is saved without one; anything else is settled first.
  const problemCount = left;
  const without = state.rows.filter((row) => state.marks.get(row.ref) === "waiting" && row.tables.length === 0);
  // TODO(seating-plan): saved parties joined into one are cancelled as replaced and nobody is told: mailedRows sees
  // only the joined row, which has no contact, so this says no emails while each member with an address finds their
  // confirmation link cancelled (ADR-0035 item 3, still open). Name here the replaced guests who have a contact so
  // the person can write to them.
  const emails = mailedRows(changed, state.sendsEmail);
  // Saved reservations the plan replaces are said, since saving cancels them: those a joined party takes the place
  // of, and the joined parties it takes apart.
  const apart = Object.keys(state.entry.plan.split ?? {}).length;
  const replaced = replacedBy(state.entry.plan).length - apart;
  const sized = <Key extends string>(key: Key, rows: typeof changed, count = rows.length) => ({ key, rows, count });
  const groups = [
    sized("seating.review.new", changed.filter((row) => !row.stored)),
    ...(["tables", "stay", "partySize", "time"] as const).map((field) =>
      sized(`seating.review.${field}`, changed.filter((row) => row.stored && row.changed.includes(field))),
    ),
    sized("seating.review.without", without),
    sized("seating.review.replaced", changed.filter((row) => row.members.some((member) => member.version)), replaced),
    sized("seating.review.apart", [], apart),
  ].filter((group) => group.count > 0);
  const created = changed.filter((row) => !row.stored).length;
  const namesOf = (rows: typeof changed) => rows.map((row) => words.name(row.ref)).join(", ");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="pr-6">
            {created > 0
              ? t("seating.review.bookTitle", { count: created, date: longDate(date) })
              : t("seating.review.title", { count: changed.length, date: longDate(date) })}
          </DialogTitle>
        </DialogHeader>
        <dl className="divide-y rounded-xl border text-sm">
          {groups.map(({ key, rows, count }) => (
            <div key={key} className="px-3.5 py-2.5">
              <dt className="font-semibold">{t(key, { count })}</dt>
              {rows.length > 0 && <dd className="mt-0.5 break-words text-muted-foreground">{namesOf(rows)}</dd>}
            </div>
          ))}
        </dl>
        <div className="flex items-start gap-3 text-sm" data-testid="plan-emails">
          <MailIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {emails.length ? (
            <p className="min-w-0 break-words">{t("seating.review.emails", { count: emails.length, names: namesOf(emails) })}</p>
          ) : (
            <p className="text-muted-foreground">{t("seating.review.noEmails")}</p>
          )}
        </div>
        {/* A colleague can take a table while this is open. */}
        {fresh && problemCount > 0 && <InlineAlert>{t("seating.toSettle", { count: problemCount })}</InlineAlert>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("seating.review.back")}
          </Button>
          <Button type="button" pending={!fresh} pendingLabel={t("seating.checking")} disabled={problemCount > 0} onClick={onApply}>
            {created > 0 ? t("seating.book", { count: created }) : t("seating.review")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
