import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BanIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { apiErrorText } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import { FieldMessage } from "@/components/form-parts";

/**
 * An unavailable time slot. It stays muted but is clickable: a click opens a popover that asks
 * the API why the time cannot be booked and offers the nearest free times.
 */
export function SlotExplanation({
  venueId,
  date,
  time,
  partySize,
  onPickNearest,
}: {
  venueId: string;
  date: string;
  time: string;
  partySize: number;
  onPickNearest: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const [open, setOpen] = useState(false);
  const { data, isPending, isError } = useQuery({
    queryKey: ["availability-explain", venueId, date, time, partySize],
    queryFn: () => api.explainAvailability(venueId, date, time, partySize),
    enabled: open,
    staleTime: 15_000,
    retry: false,
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* An anchor, not a trigger: the controlled state alone decides when it opens. */}
      <PopoverAnchor asChild>
        <Button
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          aria-label={t("availability.slot.fullLabel", { time: displayTime(time) })}
          className="h-11 justify-start gap-1.5 border-dashed bg-muted/40 px-2.5 font-medium tabular-nums text-muted-foreground shadow-none hover:bg-muted sm:h-10"
        >
          <BanIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {displayTime(time)}
        </Button>
      </PopoverAnchor>
      <PopoverContent aria-label={t("availability.why", { time: displayTime(time) })} className="space-y-2">
        <p className="text-sm font-medium">{t("availability.why", { time: displayTime(time) })}</p>
        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : isError ? (
          <FieldMessage>{t("availability.explainFailed")}</FieldMessage>
        ) : (
          <>
            <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
              {/* The app's own words for each reason, once: the engine can give two reasons with one code. */}
              {[...new Set(data.reasons.map((r) => apiErrorText(r.code) ?? r.message))].map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            {data.nearest.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs font-medium text-muted-foreground">{t("availability.nearest")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {data.nearest.map((nearest) => (
                    <Button
                      key={nearest}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="tabular-nums"
                      onClick={() => {
                        setOpen(false);
                        onPickNearest(nearest);
                      }}
                    >
                      {displayTime(nearest)}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
