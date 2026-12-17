import { MaximizeIcon, MinimizeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Zoom } from "./plan-layout";

/** Under a plan wider than the screen: whether it is shrunk to fit or scrolled at its real size, and the switch. */
export function PlanZoomBar({ zoom, fit, onZoom }: { zoom: Zoom; fit: number; onZoom: (zoom: Zoom) => void }) {
  const tr = useT();
  const fitted = zoom === "fit";
  return (
    <div className="flex items-center justify-between gap-2 border-t bg-card py-1 pl-3 pr-1 text-xs text-muted-foreground">
      <span>{fitted ? tr("floor.zoom.fitted", { percent: Math.round(fit * 100) }) : tr("floor.zoom.scrollHint")}</span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0 text-foreground"
        onClick={() => onZoom(fitted ? "actual" : "fit")}
      >
        {fitted ? <MaximizeIcon className="size-4" /> : <MinimizeIcon className="size-4" />}
        {fitted ? tr("floor.zoom.actual") : tr("floor.zoom.fit")}
      </Button>
    </div>
  );
}
