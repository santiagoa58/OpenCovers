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
  // Put away, the chat goes on: the button says when it is answering or waits for the person.
  const away = useAssistantStore((state) => state.open && state.collapsed);
  const working = useAssistantStore((state) => state.working);
  const waiting = useAssistantStore((state) => state.waiting);
  let activity = "";
  if (away && waiting > 0) activity = t("assistant.pendingCount", { count: waiting });
  if (away && working) activity = t("assistant.collapsed.answering");
  if (role !== "write" && role !== "admin") return null;

  return (
    <Button
      id={ASSISTANT_TOGGLE_ID}
      variant={open ? "secondary" : "outline"}
      className="relative px-3"
      aria-expanded={open}
      aria-controls={open ? ASSISTANT_PANEL_ID : undefined}
      onClick={toggle}
    >
      <SparklesIcon aria-hidden="true" className="text-tint" />
      <span className="sr-only md:not-sr-only">{t("assistant.title")}</span>
      {activity && (
        <span data-testid="assistant-activity" className="absolute -top-1 -right-1 flex size-3">
          {working && <span aria-hidden="true" className="absolute inline-flex size-full rounded-full bg-tint opacity-60 animate-live" />}
          <span aria-hidden="true" className="relative inline-flex size-3 rounded-full border-2 border-background bg-tint" />
          <span className="sr-only">{activity}</span>
        </span>
      )}
    </Button>
  );
}
