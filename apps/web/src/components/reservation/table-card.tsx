import { cn } from "cn";
import { BanIcon, CheckIcon, ClockIcon } from "lucide-react";
import { Seats } from "@/components/form-parts";
import { type Translate, useT } from "@/i18n";
import type { TableAvailability } from "@/lib/api";
import type { TableChoice } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";

/** What a table that the floor layout does not offer says on its card. */
function closedStatus({ reason, until }: NonNullable<TableChoice["unavailable"]>, t: Translate, displayTime: (time: string) => string): string {
  if (reason === "joined") return t("reservation.picker.joinedLater");
  return until ? t("reservation.picker.closedUntil", { time: displayTime(until) }) : t("reservation.picker.closed");
}

type CardState = "on" | "off" | "free";

const CARD_CLASS: Record<CardState, { card: string; seats: string }> = {
  on: { card: "border-primary bg-primary text-primary-foreground shadow-sm", seats: "opacity-90" },
  off: { card: "border-dashed bg-muted/50 text-muted-foreground enabled:hover:border-solid enabled:hover:bg-accent", seats: "" },
  free: { card: "bg-card hover:border-tint/50 hover:bg-accent disabled:opacity-60", seats: "text-muted-foreground" },
};

function cardState(on: boolean, off: boolean): CardState {
  if (on) return "on";
  return off ? "off" : "free";
}

/** One table of the picker: its name, its seats, and whether it is free, chosen, taken or closed. */
export function TableCard({
  table,
  on,
  hold,
  checking,
  disabled,
  onTap,
}: {
  table: TableChoice;
  on: boolean;
  /** The party that holds this table during the visit, when one does. */
  hold: TableAvailability | undefined;
  checking: boolean;
  /** Nothing can be tapped: the picker is disabled, still checking, or the table cannot be chosen. */
  disabled: boolean;
  onTap: () => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { unavailable } = table;
  const off = Boolean(hold || unavailable);
  const status = cardStatus(table, on, hold, checking, t, displayTime);
  const tone = CARD_CLASS[cardState(on, off)];
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      aria-label={`${table.name}, ${t("common.seats", { count: table.seats })}, ${status}`}
      onClick={onTap}
      className={cn(
        "flex min-h-[3.75rem] flex-col justify-between gap-1 rounded-xl border px-3 py-2 text-left press press-soft outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed",
        tone.card,
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-sm font-semibold break-words">{table.name}</span>
        <Seats count={table.seats} className={cn("text-sm", tone.seats)} />
      </span>
      <span className="flex items-start gap-1.5 text-xs font-medium">
        <StatusIcon on={on && !off} closed={Boolean(unavailable)} held={Boolean(hold)} checking={checking} />
        <span className={cn("min-w-0 break-words", !on && !off && !checking && "text-success")}>{status}</span>
      </span>
    </button>
  );
}

// TODO(phone): The table status ("Taken until 21:30", "Free") in the card above is text-xs (12px), and it is the reason a
// booking will be refused. The hold-window summary in new-reservation-table.tsx is 12px too. Use 14px.
/** A chosen table that another party holds keeps saying so: that is why the booking will be refused. */
function cardStatus(
  table: TableChoice,
  on: boolean,
  hold: TableAvailability | undefined,
  checking: boolean,
  t: Translate,
  displayTime: (time: string) => string,
): string {
  if (table.unavailable) return closedStatus(table.unavailable, t, displayTime);
  if (hold) {
    return hold.reservedUntil ? t("reservation.picker.takenUntil", { time: displayTime(hold.reservedUntil) }) : t("reservation.picker.takenNow");
  }
  if (on) return t("reservation.picker.selected");
  return checking ? t("reservation.picker.checking") : t("reservation.picker.free");
}

function StatusIcon({ on, closed, held, checking }: { on: boolean; closed: boolean; held: boolean; checking: boolean }) {
  if (on) return <CheckIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />;
  if (closed) return <BanIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />;
  if (held) return <ClockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />;
  return <span aria-hidden="true" className={cn("mt-1 size-2 shrink-0 rounded-full", checking ? "bg-muted-foreground/40" : "bg-success")} />;
}
