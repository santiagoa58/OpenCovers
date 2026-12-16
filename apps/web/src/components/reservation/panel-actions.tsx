import { ArmchairIcon, BanIcon, CheckCheckIcon, RotateCcwIcon, UserRoundXIcon } from "lucide-react";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { noShowDue, seatableNow } from "@/lib/reservation-due";
import type { ChosenTables, PanelActions } from "./use-panel-tables";

type ActionsProps = {
  chosen: ChosenTables;
  panel: PanelActions;
  onCancel: () => void;
};

/** What staff do to the reservation as a whole: seat it, end the visit, mark a no-show, cancel, or undo one. */
export function PanelStatusActions({ reservation: r, ...props }: ActionsProps & { reservation: Reservation }) {
  const t = useT();
  return (
    <section aria-label={t("reservation.panel.actions")} className="space-y-2">
      {props.panel.failure?.at === "actions" && <InlineAlert reveal>{props.panel.failure.message}</InlineAlert>}
      {r.status === "booked" && <BookedActions reservation={r} {...props} />}
      {r.status === "seated" && <SeatedActions {...props} />}
      {r.status === "attended" && (
        <UndoButton label={t("reservation.action.reopen")} disabled={props.panel.pending} onClick={() => void props.panel.change("seated")} />
      )}
      {r.status === "no_show" && (
        <UndoButton label={t("agenda.action.undoNoShow")} disabled={props.panel.pending} onClick={() => void props.panel.change("booked")} />
      )}
    </section>
  );
}

function UndoButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" className="w-full" disabled={disabled} onClick={onClick}>
      <RotateCcwIcon />
      {label}
    </Button>
  );
}

function CancelButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <Button variant="outline" className="text-destructive hover:text-destructive" disabled={disabled} onClick={onClick}>
      <BanIcon />
      {t("reservation.cancel.confirm")}
    </Button>
  );
}

/** Seat waits for the party's day and No-show for its time; before that, the panel says when Seat comes. */
function BookedActions({ reservation, chosen, panel, onCancel }: ActionsProps & { reservation: Reservation }) {
  const t = useT();
  const { selected, saved, dirty, ready, names } = chosen;
  const seatable = seatableNow(reservation);
  const noShow = noShowDue(reservation);
  return (
    <>
      {seatable ? (
        <>
          <Button size="lg" className="h-12 w-full text-base" disabled={panel.pending || !ready} onClick={() => void panel.seat()}>
            <ArmchairIcon className="size-5" />
            {selected.length > 0 && (dirty || saved.length === 0)
              ? t("reservation.panel.seatAt", { tables: names(selected) })
              : t("agenda.action.seat")}
          </Button>
          {selected.length === 0 && <p className="text-sm text-muted-foreground">{t("reservation.panel.chooseTableFirst")}</p>}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("reservation.panel.seatOnDay")}</p>
      )}
      <div className={noShow ? "grid grid-cols-2 gap-2 max-xs:grid-cols-1" : "grid grid-cols-1"}>
        {noShow && (
          <Button variant="outline" disabled={panel.pending} onClick={() => void panel.change("no_show")}>
            <UserRoundXIcon />
            {t("common.status.noShow")}
          </Button>
        )}
        <CancelButton disabled={panel.pending} onClick={onCancel} />
      </div>
    </>
  );
}

function SeatedActions({ panel, onCancel }: ActionsProps) {
  const t = useT();
  return (
    <>
      <Button size="lg" className="h-12 w-full text-base" disabled={panel.pending} onClick={() => void panel.change("attended")}>
        <CheckCheckIcon className="size-5" />
        {t("reservation.action.end")}
      </Button>
      <p className="text-sm text-muted-foreground">{t("reservation.panel.endHint")}</p>
      <div className="grid grid-cols-2 gap-2 max-xs:grid-cols-1">
        <Button variant="outline" disabled={panel.pending} onClick={() => void panel.change("booked")}>
          <RotateCcwIcon />
          {t("agenda.action.undoSeating")}
        </Button>
        <CancelButton disabled={panel.pending} onClick={onCancel} />
      </div>
    </>
  );
}
