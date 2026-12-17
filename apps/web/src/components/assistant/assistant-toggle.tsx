import { SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { ASSISTANT_PANEL_ID, ASSISTANT_TOGGLE_ID } from "./panel-ids";

/** Opens and closes the assistant. Only a member who may change reservations has it. */
export function AssistantToggle() {
  const t = useT();
  const venueId = useUiStore((state) => state.venueId);
  const role = useVenues().data?.venues.find((venue) => venue.id === venueId)?.role;
  // A panel that is out of the way is not open to look at: the button brings it back.
  const open = useAssistantStore((state) => state.open && !state.collapsed);
  const toggle = useAssistantStore((state) => state.toggle);
  if (role !== "write" && role !== "admin") return null;

  return (
    <Button
      id={ASSISTANT_TOGGLE_ID}
      variant={open ? "secondary" : "outline"}
      className="px-3"
      aria-expanded={open}
      aria-controls={open ? ASSISTANT_PANEL_ID : undefined}
      onClick={toggle}
    >
      <SparklesIcon aria-hidden="true" className="text-tint" />
      <span className="sr-only md:not-sr-only">{t("assistant.title")}</span>
    </Button>
  );
}
