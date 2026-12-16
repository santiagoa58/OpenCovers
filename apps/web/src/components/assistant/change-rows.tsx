import type { ReactNode } from "react";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";

/** The pieces the cards are made of: who a change is about, and a value before and after it. */

/** Who a change is about: the guest, the size of the party and when. */
export function Who({ name, partySize, time, date }: { name?: string; partySize: number; time: string; date?: string }) {
  const t = useT();
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="min-w-0 font-medium break-words">{name || t("assistant.value.unnamed")}</span>
      <span className="text-muted-foreground">
        {t("common.partyOf", { count: partySize })}
        {" · "}
        {date ? `${date}, ${time}` : time}
      </span>
    </p>
  );
}

/** A label and its value: side by side, or one above the other when the label is a whole phrase. */
export function Row({ label, stacked = false, children }: { label: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div className={cn(!stacked && "flex gap-3")}>
      <dt className={cn("text-muted-foreground", stacked ? "text-xs" : "w-16 shrink-0")}>{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

/** A value before and after the change. The arrow is for the eye; a screen reader hears the sentence instead. */
export function Shift({ before, after, spoken }: { before: ReactNode; after: ReactNode; spoken?: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden={spoken ? true : undefined} className="contents">
        <span className="text-muted-foreground">{before}</span>
        <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="font-semibold">{after}</span>
      </span>
      {spoken && <span className="sr-only">{spoken}</span>}
    </span>
  );
}
