import { LayoutGridIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { shortDate } from "@/lib/layout-words";
import { useAssistantStore } from "@/stores/assistant-store";
import { floorPlace, type LayoutOutcome } from "./layout-changes";
import { useBeside } from "./use-beside";

/** Under an applied change of the layouts: the way to the floor, on the day the change is for, where its tables are drawn. */
export function ShowFloor({ outcome }: { outcome: LayoutOutcome }) {
  const t = useT();
  const nav = useNavigation();
  const beside = useBeside();
  const setCollapsed = useAssistantStore((state) => state.setCollapsed);
  const place = floorPlace(outcome);
  if (!nav || !place) return null;
  const open = () => {
    nav.goTo("floor", undefined, place);
    // On a phone or a tablet the panel covers the floor.
    if (!beside) setCollapsed(true);
  };
  return (
    <Button variant="link" size="sm" className="h-auto min-h-11 p-0 has-[>svg,>[data-idle]>svg]:px-0 sm:min-h-8" onClick={open}>
      {/* The icon the menu gives the floor, so the way there is known for what it is. */}
      <LayoutGridIcon aria-hidden="true" />
      {place.date ? t("assistant.layout.showDay", { date: shortDate(place.date) }) : t("assistant.layout.showNow")}
    </Button>
  );
}
