import { ArmchairIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Ticker } from "@/components/ui/ticker";
import { useT } from "@/i18n";
import type { WaitlistEntry } from "@/lib/api";
import { waitText, waitTone, type WaitTone } from "./wait";

const TONE_TEXT: Record<WaitTone, string> = { ok: "", soon: "text-warning", long: "text-destructive" };

export function WaitlistSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export function EmptyWaitlist({ onAdd }: { onAdd: () => void }) {
  const t = useT();
  return (
    <EmptyState
      icon={ArmchairIcon}
      title={t("waitlist.empty.title")}
      description={t("waitlist.empty.description")}
      action={
        <Button variant="outline" onClick={onAdd}>
          <PlusIcon /> {t("waitlist.addParty")}
        </Button>
      }
    />
  );
}

/** How many parties and guests wait, and the longest wait, coloured like its row. */
export function WaitlistSummary({ entries, now }: { entries: WaitlistEntry[]; now: number }) {
  const t = useT();
  const longest = entries[0];
  return (
    <dl data-testid="waitlist-summary" className="grid grid-cols-3 divide-x overflow-hidden rounded-xl border bg-card max-xs:grid-cols-1 max-xs:divide-x-0 max-xs:divide-y">
      <Figure label={t("waitlist.stat.parties")} value={entries.length} />
      <Figure label={t("waitlist.stat.guests")} value={entries.reduce((n, entry) => n + entry.partySize, 0)} />
      <Figure
        label={t("waitlist.stat.longestWait")}
        value={longest ? waitText(longest.createdAt, now) : "—"}
        className={longest ? TONE_TEXT[waitTone(longest.createdAt, now)] : undefined}
      />
    </dl>
  );
}

/** One figure of the summary: the number with the word that says what it counts. */
function Figure({ label, value, className }: { label: string; value: string | number; className?: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse px-3 py-2.5 max-xs:flex-row max-xs:items-baseline max-xs:justify-between max-xs:gap-3 max-2xs:flex-col-reverse max-2xs:items-start max-2xs:gap-0 sm:px-4">
      <dt className="truncate text-xs text-muted-foreground max-xs:text-sm max-xs:whitespace-normal">{label}</dt>
      <dd className={cn("font-display text-xl text-balance tabular-nums sm:text-2xl", className)}>
        <Ticker value={value} />
      </dd>
    </div>
  );
}

// TODO(phone): The summary labels (parties, guests, longest wait) are text-xs (12px) and so is this legend, which is the
// only place that says what the amber and red wait colours mean. Use 14px.
export function WaitlistLegend() {
  const t = useT();
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
        {t("waitlist.legend.soon")}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
        {t("waitlist.legend.long")}
      </span>
    </p>
  );
}
