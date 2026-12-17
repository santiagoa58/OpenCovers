import { useQueryClient } from "@tanstack/react-query";
import { CircleCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { setUrlParams } from "@/lib/url-state";
import { useSeatingStore } from "@/stores/seating-store";
import { undoPlan } from "./use-plan";

/**
 * Said once a plan is saved: what was booked and changed, on which day, who waits for a table and who was written to.
 * It stays until the person closes it, with the way to the day's reservations and the way to take it back.
 */
export function SavedPlanDialog() {
  const t = useT();
  const queryClient = useQueryClient();
  const saved = useSeatingStore((state) => state.saved);
  const { showSaved, askUndo } = useSeatingStore.getState();
  if (!saved) return null;
  const { date, booked, changed, without, emails, undo } = saved;
  const day = longDate(date);
  const close = () => showSaved(null);
  const takeBack = () => {
    close();
    if (!undo) return;
    if (undo.emails.length) askUndo(undo);
    else void undoPlan(queryClient, undo.venueId, undo.body);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-6">
            <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
            {booked > 0 ? t("seating.saved.booked", { count: booked, date: day }) : t("seating.saved.changed", { count: changed, date: day })}
          </DialogTitle>
        </DialogHeader>
        <ul className="space-y-1.5 text-sm">
          {booked > 0 && changed > 0 && <li>{t("seating.saved.alsoChanged", { count: changed })}</li>}
          {without > 0 && <li className="text-warning">{t("seating.saved.without", { count: without })}</li>}
          {emails !== null && <li className="text-muted-foreground">{emails > 0 ? t("seating.saved.emails", { count: emails }) : t("seating.saved.noEmails")}</li>}
        </ul>
        <DialogFooter>
          {undo && (
            <Button type="button" variant="outline" onClick={takeBack}>
              {t("common.undo")}
            </Button>
          )}
          <Button
            type="button"
            onClick={() => {
              close();
              setUrlParams({ view: "agenda", date, plan: null });
            }}
          >
            {t("seating.saved.see")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
