import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { layoutError } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { layoutName, plannedText } from "@/lib/layout-words";
import { newlyWithoutTable } from "@/lib/layouts";
import { NeedTableList } from "./need-table";

/**
 * Who a change would leave without a table, asked before it is made. `body` is the change, and `ask` sends it as a
 * trial. `edited` is the choice the change is an edit of: it is not said to take its own place.
 */
export function LayoutPreview({
  venueId,
  view,
  body,
  ask,
  edited,
}: {
  venueId: string;
  view: Layouts;
  body: unknown;
  ask: () => Promise<Layouts>;
  edited?: string;
}) {
  const t = useT();
  // Asked once for each change: the key keeps it out of what is refreshed when the layouts change, which they do when
  // this one is made.
  const preview = useQuery({ queryKey: ["layout-preview", { venueId, body }], queryFn: ask, retry: false, gcTime: 0 });
  const arrival = useArrival(preview.isPending);
  if (preview.isPending) {
    // As tall as the line of the answer it waits for, which then fades in in its place.
    return (
      <div role="status" aria-label={t("layouts.use.checking")}>
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  }
  if (preview.isError) {
    return (
      <InlineAlert
        action={
          <Button type="button" size="sm" variant="outline" onClick={() => void preview.refetch()}>
            {t("common.tryAgain")}
          </Button>
        }
      >
        {layoutError(preview.error, t("layouts.use.checkFailed"))}
      </InlineAlert>
    );
  }
  const { choices } = preview.data;
  const days = newlyWithoutTable(view, preview.data);
  const replaced = view.choices
    .filter((choice) => choice.id !== edited && Date.parse(choice.startsAt) > Date.now() && !choices.some((other) => other.id === choice.id))
    .map((choice) => t("layouts.schedule.entry", { name: layoutName(view, choice.layoutId, Boolean(choice.changes)), when: plannedText(choice) }));
  return (
    <>
      {replaced.length > 0 && <InlineAlert tone="info" className={arrival}>{t("layouts.use.replaces", { names: replaced.join(", ") })}</InlineAlert>}
      {days.length ? (
        <NeedTableList days={days} hint={t("layouts.use.needHint")} className={arrival} />
      ) : (
        <p role="status" className={cn("text-sm text-muted-foreground", arrival)}>
          {t(preview.data.needTable.length ? "layouts.use.nobodyElse" : "layouts.use.nobody")}
        </p>
      )}
    </>
  );
}
