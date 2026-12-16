import { ArrowRightLeftIcon, ListIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Moving } from "./use-floor-move";

/** Over the plan while a party is moved: who, the list of targets, and the way out. */
export function MovingBanner({ moving, onList, onCancel }: { moving: Moving; onList: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <div
      role="status"
      data-testid="floor-moving"
      // Stays in view under the top bar while the plan is scrolled, so the way out is always at hand.
      className="sticky top-[4.5rem] z-[5] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-tint/40 bg-accent px-4 py-2.5 text-sm text-accent-foreground shadow-md"
    >
      <span className="inline-flex min-w-0 items-center gap-2 font-medium">
        <ArrowRightLeftIcon className="size-4 shrink-0" aria-hidden="true" />
        {moving.guestName ? t("floor.moving.banner", { name: moving.guestName }) : t("floor.moving.bannerUnnamed")}
      </span>
      <span className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={onList}>
          <ListIcon />
          {t("floor.moving.list")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <XIcon />
          {t("floor.moving.cancel")}
        </Button>
      </span>
    </div>
  );
}
