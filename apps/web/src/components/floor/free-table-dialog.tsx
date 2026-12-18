import { cn } from "cn";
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
import { seatsWith, tablesWith } from "@/lib/layouts";
import { useTimeDisplay, useTwelveHour } from "@/lib/time-format";

/**
 * What to do with a free table during service: sit a walk-in at it, sit a booked party at it (which also gives that
 * party this table), or book it. Parties that fit the table and have no table yet come first. A table that the floor
 * layout joins with others stands for all of them.
 */
export function FreeTableDialog({
  table,
  tables = [],
  arriving,
  tableNames,
  pending,
  onWalkIn,
  onReserve,
  onSeatHere,
  onClose,
}: {
  table: FloorTable | null;
  /** The room, to know who comes next at the tables this one is joined with. */
  tables?: FloorTable[];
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
  const twelveHour = useTwelveHour();
  const seats = table ? seatsWith(table) : 0;
  const ids = table ? tablesWith(table) : [];
  const name = ids.length > 1 ? ids.map((id) => tableNames.get(id) ?? id).join(" + ") : (table?.name ?? "");
  const next = [table, ...tables.filter((other) => ids.includes(other.id))]
    .flatMap((member) => member?.next ?? [])
    .sort((a, b) => a.time.localeCompare(b.time))[0];
  const parties = [...arriving].sort(
    (a, b) =>
      Number(a.partySize > seats) - Number(b.partySize > seats) || // i18n-ok
      Number((a.tables ?? []).length > 0) - Number((b.tables ?? []).length > 0),
  );

  return (
    <Dialog open={table !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent onCloseAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("floor.freeTable.title", { name, seats: t("common.seats", { count: seats }) })}</DialogTitle>
          <DialogDescription>
            {next
              ? t("floor.freeTable.freeUntil", { time: displayTime(next.time), guest: next.guestName || t("agenda.rowGuestless") })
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
                const guest = r.guest.name || t("agenda.rowGuestless");
                const held = r.tables ?? [];
                return (
                  <li key={r.id}>
                    <ChoiceButton
                      chevron
                      disabled={pending}
                      aria-label={t("floor.freeTable.seatNamed", { name: guest, table: name })}
                      onClick={() => onSeatHere(r)}
                    >
                      <span className={cn("shrink-0 font-semibold whitespace-nowrap tabular-nums", twelveHour ? "w-[4.5rem]" : "w-12")}>{displayTime(r.time)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{guest}</span>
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
