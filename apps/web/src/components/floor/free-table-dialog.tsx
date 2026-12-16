import { CalendarPlusIcon, UserRoundCheckIcon } from "lucide-react";
import { PartySize } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { ChoiceButton } from "@/components/ui/choice-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { FloorTable, Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

/**
 * What to do with a free table during service: sit a walk-in at it, sit a booked party at it (which also gives that
 * party this table), or book it. Parties that fit the table and have no table yet come first.
 */
export function FreeTableDialog({
  table,
  arriving,
  tableNames,
  pending,
  onWalkIn,
  onReserve,
  onSeatHere,
  onClose,
}: {
  table: FloorTable | null;
  /** Booked parties around now, nearest first. */
  arriving: Reservation[];
  tableNames: Map<string, string>;
  pending: boolean;
  onWalkIn: () => void;
  onReserve: () => void;
  onSeatHere: (reservation: Reservation) => void;
  onClose: () => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const seats = table?.seats ?? 0;
  const parties = [...arriving].sort(
    (a, b) =>
      Number(a.partySize > seats) - Number(b.partySize > seats) || // i18n-ok
      Number((a.tables ?? []).length > 0) - Number((b.tables ?? []).length > 0),
  );

  return (
    <Dialog open={table !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent onCloseAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("floor.freeTable.title", { name: table?.name ?? "", seats: t("common.seats", { count: seats }) })}</DialogTitle>
          <DialogDescription>
            {table?.next
              ? t("floor.freeTable.freeUntil", { time: displayTime(table.next.time), guest: table.next.guestName || t("agenda.rowGuestless") })
              : t("floor.freeTable.free")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-2">
          <ChoiceButton icon={UserRoundCheckIcon} title={t("floor.freeTable.walkIn")} disabled={pending} onClick={onWalkIn} />
          <ChoiceButton icon={CalendarPlusIcon} title={t("floor.freeTable.reserve")} disabled={pending} onClick={onReserve} />
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">{t("floor.freeTable.seatArriving")}</h3>
          {parties.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("floor.freeTable.none")}</p>
          ) : (
            <ul className="-mx-1 max-h-[40vh] space-y-1 overflow-y-auto px-1 pb-1">
              {parties.map((r) => {
                const name = r.guest.name || t("agenda.rowGuestless");
                const held = r.tables ?? [];
                return (
                  <li key={r.id}>
                    <ChoiceButton
                      chevron
                      disabled={pending}
                      aria-label={t("floor.freeTable.seatNamed", { name, table: table?.name ?? "" })}
                      onClick={() => onSeatHere(r)}
                    >
                      <span className="w-12 shrink-0 font-semibold tabular-nums">{displayTime(r.time)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{name}</span>
                        <span className="flex flex-wrap items-center gap-x-2 text-xs font-normal text-muted-foreground">
                          <PartySize count={r.partySize} />
                          <span className="truncate">
                            {held.length > 0
                              ? t("floor.freeTable.nowAt", { tables: held.map((id) => tableNames.get(id) ?? id).join(", ") })
                              : t("floor.service.noTable")}
                          </span>
                        </span>
                      </span>
                      {seats < r.partySize && <Pill tone="warning">{t("floor.move.tooSmall", { count: seats })}</Pill>}
                    </ChoiceButton>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
