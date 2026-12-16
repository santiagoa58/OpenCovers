import { ArmchairIcon, ClockIcon, GlobeIcon, LoaderCircleIcon, MapPinIcon, UsersIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { AnimatedRow } from "@/components/ui/motion-list";
import { Pill } from "@/components/pill";
import { t, useT } from "@/i18n";
import type { WaitlistEntry } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { WAIT_EDGE, WAIT_PILL, waitText, waitTone, windowText, type WaitTone } from "./wait";

export function WaitlistRow({
  entry,
  position,
  now,
  seating = false,
  disabled = false,
  onSeat,
  onRemove,
}: {
  entry: WaitlistEntry;
  position: number;
  /** The clock the wait is measured against, so every row of the list shows the same minute. */
  now: number;
  /** This party's seat request is on its way. */
  seating?: boolean;
  /** Another party is being seated: one seat at a time, so two taps cannot take the same table. */
  disabled?: boolean;
  onSeat: () => void;
  onRemove: () => void;
}) {
  // Subscribes the row to the language; the strings come from the module's `t`, which reads the same language.
  useT();
  const name = entry.guestName || t("waitlist.unnamed");
  const tone = waitTone(entry.createdAt, now);

  return (
    <AnimatedRow
      data-slot="waitlist-row"
      data-wait={tone}
      className={cn(
        "relative grid gap-x-4 gap-y-3 px-4 py-3.5 transition-colors md:grid-cols-[minmax(0,1fr)_auto] md:items-center",
        "before:absolute before:inset-y-0 before:left-0 before:w-1",
        WAIT_EDGE[tone],
      )}
    >
      <div className="flex min-w-0 items-start gap-3 max-2xs:flex-col max-2xs:gap-2">
        {/* Every place in line is the same width, so the names start on one line down the list. */}
        <Pill tone={position === 1 ? "primary" : "muted"} className="mt-0.5 h-7 w-12 shrink-0 justify-center px-0 font-semibold tabular-nums">
          <span className="sr-only">{t("waitlist.position", { position })}</span>
          <span aria-hidden="true">{position === 1 ? t("waitlist.next") : `#${position}`}</span>
        </Pill>
        <PartyDetails entry={entry} name={name} tone={tone} wait={waitText(entry.createdAt, now)} />
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:pl-15 max-xs:pl-0">
        <Button
          variant={position === 1 ? "default" : "outline"}
          className="max-md:flex-1"
          disabled={seating || disabled}
          onClick={onSeat}
          aria-label={t("waitlist.seatNamed", { name })}
        >
          {seating ? <LoaderCircleIcon aria-hidden="true" className="animate-spin" /> : <ArmchairIcon aria-hidden="true" />}
          {seating ? t("waitlist.seating") : t("waitlist.seat")}
        </Button>
        <Button variant="ghost" className="text-muted-foreground" disabled={seating} onClick={onRemove} aria-label={t("waitlist.removeNamed", { name })}>
          <XIcon aria-hidden="true" />
          {t("waitlist.removeShort")}
        </Button>
      </div>
    </AnimatedRow>
  );
}

/** Who is waiting, for how long, and what they asked for. */
function PartyDetails({ entry, name, tone, wait }: { entry: WaitlistEntry; name: string; tone: WaitTone; wait: string }) {
  const displayTime = useTimeDisplay();
  const window = windowText(entry, displayTime);
  return (
    <div className="min-w-0 flex-1 max-2xs:w-full">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className={cn("min-w-0 font-medium break-words", !entry.guestName && "text-muted-foreground")}>{name}</span>
        <Pill tone={WAIT_PILL[tone]} className="gap-1">
          <ClockIcon aria-hidden="true" className="size-3" />
          {t("waitlist.waitingFor", { time: wait })}
        </Pill>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 text-foreground">
          <UsersIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          {t("common.guests", { count: entry.partySize })}
        </span>
        {entry.zone && (
          <span className="inline-flex items-center gap-1">
            <MapPinIcon aria-hidden="true" className="size-3.5" />
            {t("waitlist.prefers", { zone: entry.zone })}
          </span>
        )}
        {window && <span>{window}</span>}
        {entry.source === "widget" && (
          <span className="inline-flex items-center gap-1">
            <GlobeIcon aria-hidden="true" className="size-3.5" />
            {t("waitlist.joinedOnline")}
          </span>
        )}
      </div>
      {entry.guestContact && <div className="mt-0.5 truncate text-sm text-muted-foreground">{entry.guestContact}</div>}
    </div>
  );
}
