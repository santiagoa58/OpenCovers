import { useState } from "react";
import { ChevronDownIcon, LayoutPanelTopIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { layoutName, whyText } from "@/lib/layout-words";
import { LayoutSheet } from "./layout-sheet";

/**
 * Which floor layout is on at the moment the floor shows, why and until when. Those who may change it open the choice
 * from its name; someone who can only view reads it, and reads nothing while the floor is the normal one.
 */
export function LayoutBar({ venueId, view, at }: { venueId: string; view: Layouts; at?: { date: string; time: string } }) {
  const t = useT();
  const readOnly = useNavigation()?.role === "read";
  const [choosing, setChoosing] = useState(false);
  const why = whyText(view, at);
  const label = t("layouts.button", { name: layoutName(view, view.on.layoutId, view.on.changed) });
  if (readOnly && view.on.reason === "normal") return null;
  return (
    <div data-testid="layout-bar" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {readOnly ? (
        <span className="font-medium">{label}</span>
      ) : (
        <Button variant="outline" className="min-w-0 px-3" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
          <LayoutPanelTopIcon aria-hidden="true" />
          <span className="truncate">{label}</span>
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      )}
      {why && <span className="text-muted-foreground">{why}</span>}
      {choosing && <LayoutSheet venueId={venueId} view={view} date={at?.date ?? null} onClose={() => setChoosing(false)} />}
    </div>
  );
}
