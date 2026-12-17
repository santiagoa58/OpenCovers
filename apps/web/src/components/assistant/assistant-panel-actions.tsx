import type { Ref } from "react";
import { ChevronDownIcon, HistoryIcon, SquarePenIcon, XIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

/** The ways to change the conversation, and to put the panel away, in the header of the panel. */
export interface PanelActionsProps {
  beside: boolean;
  /** Absent while there is nothing to start over from. */
  onNewChat?: () => void;
  /** Absent while there are no earlier chats. `listing`: the list is what the panel shows. */
  earlier?: { listing: boolean; onToggle: () => void };
  /** Only where the panel covers the screen. */
  onCollapse: () => void;
  onClose: () => void;
  closeButton: Ref<HTMLButtonElement>;
}

export function PanelActions({ beside, onNewChat, earlier, onCollapse, onClose, closeButton }: PanelActionsProps) {
  const t = useT();
  return (
    <div className="flex items-center gap-1">
      {onNewChat && (
        <Button variant="ghost" size="sm" onClick={onNewChat}>
          <SquarePenIcon aria-hidden="true" />
          {t("assistant.newChat")}
        </Button>
      )}
      {earlier && (
        <Button
          variant={earlier.listing ? "secondary" : "ghost"}
          size={beside ? "icon-sm" : "icon"}
          aria-label={t("assistant.history.open")}
          aria-pressed={earlier.listing}
          onClick={earlier.onToggle}
        >
          <HistoryIcon className="size-5" />
        </Button>
      )}
      {!beside && (
        <Button variant="ghost" size="icon" aria-label={t("assistant.collapse")} onClick={onCollapse}>
          <ChevronDownIcon className="size-5" />
        </Button>
      )}
      {beside ? (
        <Button ref={closeButton} variant="ghost" size="icon-sm" aria-label={t("assistant.close")} onClick={onClose}>
          <XIcon className="size-5" />
        </Button>
      ) : (
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label={t("assistant.close")}>
            <XIcon className="size-5" />
          </Button>
        </Dialog.Close>
      )}
    </div>
  );
}
