import { ArmchairIcon, ClockIcon, GlobeIcon, LoaderCircleIcon, MapPinIcon, UsersIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Pill, type PillTone } from "@/components/pill";
import { t, useT } from "@/i18n";
import type { WaitlistEntry } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

/** A wait gets a colour at these marks, in minutes: amber means "seat them soon", red means "they have waited long". */
export const WAIT_SOON_MINUTES = 15;
export const WAIT_LONG_MINUTES = 30;

export type WaitTone = "ok" | "soon" | "long";

export function waitTone(createdAt: string, now: number = Date.now()): WaitTone {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  if (minutes >= WAIT_LONG_MINUTES) return "long";
  return minutes >= WAIT_SOON_MINUTES ? "soon" : "ok";
}

const WAIT_PILL: Record<WaitTone, PillTone> = { ok: "muted", soon: "warning", long: "danger" };

/** A wait in words with its unit: "under 1 min", "42 min", "1 h 5 min". Never a bare number. */
export function waitText(createdAt: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  if (minutes < 1) return t("waitlist.wait.under");
  if (minutes < 60) return t("waitlist.wait.minutes", { minutes });
  return minutes % 60 === 0
    ? t("waitlist.wait.hours", { hours: Math.floor(minutes / 60) })
    : t("waitlist.wait.hoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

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
  const time = useTimeDisplay();
  const name = entry.guestName || t("waitlist.unnamed");
  const tone = waitTone(entry.createdAt, now);
  const wait = waitText(entry.createdAt, now);
  const next = position === 1;
  const window =
    entry.windowStart && entry.windowEnd
      ? t("waitlist.window", { from: time(entry.windowStart), to: time(entry.windowEnd) })
      : entry.windowStart
        ? t("waitlist.windowFrom", { from: time(entry.windowStart) })
        : null;

  return (
    <li
      data-slot="waitlist-row"
      data-wait={tone}
      className={cn(
        "relative grid gap-x-4 gap-y-3 px-4 py-3.5 transition-colors md:grid-cols-[minmax(0,1fr)_auto] md:items-center",
        "animate-in fade-in-0 slide-in-from-bottom-1 duration-300",
        // The colour of the wait runs down the edge of the row, so the eye finds the long waits without reading.
        "before:absolute before:inset-y-0 before:left-0 before:w-1",
        tone === "ok" && "before:bg-transparent",
        tone === "soon" && "before:bg-warning",
        tone === "long" && "before:bg-destructive",
      )}
    >
      <div className="flex min-w-0 items-start gap-3 max-2xs:flex-col max-2xs:gap-2">
        <span
          className={cn(
            "mt-0.5 flex h-7 w-12 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
            next ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <span className="sr-only">{t("waitlist.position", { position })}</span>
          <span aria-hidden="true">{next ? t("waitlist.next") : `#${position}`}</span>
        </span>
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
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:pl-15 max-xs:pl-0">
        <Button
          variant={next ? "default" : "outline"}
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
    </li>
  );
}
