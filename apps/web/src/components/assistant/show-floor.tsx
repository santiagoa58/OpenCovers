import { useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { shortDate } from "@/lib/layout-words";
import { setUrlParams } from "@/lib/url-state";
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
    nav.goTo("floor");
    // The day belongs to the screen that has just opened, so it is not a step of its own for the Back button.
    setUrlParams({ date: place.date, time: place.time }, "replace");
    // On a phone or a tablet the panel covers the floor.
    if (!beside) setCollapsed(true);
  };
  return (
    <Button variant="ghost" size="sm" onClick={open}>
      {place.date ? t("assistant.layout.showDay", { date: shortDate(place.date) }) : t("assistant.layout.showNow")}
    </Button>
  );
}
