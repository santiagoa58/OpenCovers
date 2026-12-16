import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClockIcon, PlusIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { canAddOpeningHours, useNavigation } from "@/components/layout/navigation";
import { ServiceFormDialog } from "@/components/setup/service-form-dialog";
import { Button } from "@/components/ui/button";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";

/** Everything that is worked out from the opening hours: what can be booked, the load of a day and the plan. */
const DEPENDS_ON_HOURS = ["services", "availability", "pacing", "floor", "table-availability"];

/**
 * True once the venue's opening hours (its services) are read and there are none: no time of any day can be
 * booked. False while they load, so a screen never says "no opening hours" about hours it has not read.
 */
export function useNoOpeningHours(venueId: string | null): boolean {
  const { data } = useServices(venueId);
  // Only a list that was read and is empty counts: an answer of another shape says nothing about the hours.
  return Array.isArray(data?.services) && data.services.length === 0;
}

/**
 * The form that adds opening hours, opened from wherever they are missing. When it closes, every screen that
 * depends on them reads its data again, so the place the person was looking at fills in without a reload.
 */
export function AddOpeningHoursDialog({
  venueId,
  open,
  onOpenChange,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  return (
    <ServiceFormDialog
      venueId={venueId}
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) return;
        for (const key of DEPENDS_ON_HOURS) void queryClient.invalidateQueries({ queryKey: [key, venueId] });
      }}
    />
  );
}

/**
 * What a screen says where nothing can be booked for want of opening hours, and the way out of it. `scope` is
 * "venue" when the venue has none at all and "day" when only the day being looked at has none. Someone who may
 * add them gets the button, which opens the form right there; anyone else is told who can.
 *
 * `variant` "panel" stands in for a whole list; "inline" is a note inside a form or a sheet.
 */
export function NoOpeningHours({
  venueId,
  scope = "venue",
  variant = "panel",
  className,
}: {
  venueId: string;
  scope?: "venue" | "day";
  variant?: "panel" | "inline";
  className?: string;
}) {
  const t = useT();
  const mayAdd = canAddOpeningHours(useNavigation()?.role);
  const [adding, setAdding] = useState(false);
  const title = t(scope === "venue" ? "layout.hours.none.title" : "layout.hours.day.title");
  const description = t(
    scope === "venue"
      ? mayAdd ? "layout.hours.none.description" : "layout.hours.none.ask"
      : mayAdd ? "layout.hours.day.description" : "layout.hours.day.ask",
  );
  const button = mayAdd && (
    <Button
      type="button"
      // A day without hours is often meant (a weekly closing day), so adding them is offered, not pressed on the person.
      variant={scope === "venue" ? "default" : "outline"}
      className={variant === "panel" ? "mt-2" : "w-full sm:w-auto"}
      onClick={() => setAdding(true)}
    >
      <PlusIcon aria-hidden="true" />
      {t("layout.hours.add")}
    </Button>
  );
  const dialog = mayAdd && <AddOpeningHoursDialog venueId={venueId} open={adding} onOpenChange={setAdding} />;

  if (variant === "panel") {
    return (
      <div data-slot="no-opening-hours" className={className}>
        <EmptyState icon={CalendarClockIcon} title={title} description={description} action={button || undefined} />
        {dialog}
      </div>
    );
  }
  return (
    <div
      data-slot="no-opening-hours"
      className={cn("flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-3 text-sm", className)}
    >
      <div className="flex items-start gap-3">
        <CalendarClockIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
        <p className="min-w-0">
          <span className="block font-semibold">{title}</span>
          <span className="text-muted-foreground">{description}</span>
        </p>
      </div>
      {button}
      {dialog}
    </div>
  );
}
