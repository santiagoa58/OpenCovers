import { useQuery } from "@tanstack/react-query";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { layoutError } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { NeedTableList } from "./need-table";

/** Who a change would leave without a table, asked before it is made. `body` is the change, and `ask` sends it as a trial. */
export function LayoutPreview({ venueId, body, ask }: { venueId: string; body: unknown; ask: () => Promise<Layouts> }) {
  const t = useT();
  // Asked once for each change: the key keeps it out of what is refreshed when the layouts change, which they do when
  // this one is made.
  const preview = useQuery({ queryKey: ["layout-preview", { venueId, body }], queryFn: ask, retry: false, gcTime: 0 });
  if (preview.isPending) {
    return (
      <div role="status" aria-label={t("layouts.use.checking")}>
        <Skeleton className="h-12 w-full" />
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
  const days = preview.data.needTable;
  return days.length ? (
    <NeedTableList days={days} hint={t("layouts.use.needHint")} />
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      {t("layouts.use.nobody")}
    </p>
  );
}
