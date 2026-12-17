import type { PillTone } from "@/components/pill";
import { Pill } from "@/components/pill";
import { Ticker } from "@/components/ui/ticker";
import { useT, type MessageKey } from "@/i18n";

const STATUS: Record<string, { labelKey: MessageKey; tone: PillTone }> = {
  booked: { labelKey: "common.status.booked", tone: "info" },
  seated: { labelKey: "common.status.seated", tone: "success" },
  attended: { labelKey: "common.status.attended", tone: "muted" },
  no_show: { labelKey: "common.status.noShow", tone: "warning" },
  cancelled: { labelKey: "common.status.cancelled", tone: "danger" },
};

/** Reservation status as a colored pill with a dot, so the state reads before the label does. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const translate = useT();
  const s = STATUS[status] ?? STATUS.attended;
  return (
    // A new state changes the colour and lifts the new word into place, so a row that was just seated says so.
    <Pill tone={s.tone} dot className={className}>
      <Ticker value={status}>{STATUS[status] ? translate(s.labelKey) : status}</Ticker>
    </Pill>
  );
}
