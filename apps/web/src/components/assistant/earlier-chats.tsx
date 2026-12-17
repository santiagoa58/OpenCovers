import { useState } from "react";
import { ArrowLeftIcon, Trash2Icon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { SavedChat } from "@/lib/assistant-chat-storage";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { firstRequest, lastUsed } from "./chat-title";

/** The earlier conversations of this restaurant, the most recently used first: tap one to go on with it. */
export function EarlierChats({ venueId, chats, onBack }: { venueId: string; chats: SavedChat[]; onBack: () => void }) {
  const t = useT();
  const [deleting, setDeleting] = useState<string | null>(null);
  const titled = (chat: SavedChat) => firstRequest(chat.messages) || t("assistant.history.untitled");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <h3 className="px-1 text-sm font-semibold">{t("assistant.history.open")}</h3>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon aria-hidden="true" />
          {t("assistant.history.back")}
        </Button>
      </div>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
        {chats.map((chat) => (
          <li key={chat.id} className="flex items-center gap-1 pr-2">
            <button
              type="button"
              aria-label={t("assistant.history.resume", { title: titled(chat) })}
              onClick={() => useChatsStore.getState().resume(venueId, chat.id)}
              className="min-h-14 min-w-0 flex-1 px-4 py-2.5 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              <span className="line-clamp-2 text-sm font-medium break-words">{titled(chat)}</span>
              <span className="block text-xs text-muted-foreground">{lastUsed(chat.updatedAt)}</span>
            </button>
            <Button variant="ghost" size="icon" aria-label={t("assistant.history.delete", { title: titled(chat) })} onClick={() => setDeleting(chat.id)}>
              <Trash2Icon className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{t("assistant.history.note")}</p>
      <ConfirmDialog
        open={deleting !== null}
        title={t("assistant.history.confirm.title")}
        description={t("assistant.history.confirm.description")}
        confirmLabel={t("assistant.history.confirm.action")}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) useChatsStore.getState().remove(deleting);
          setDeleting(null);
        }}
      />
    </div>
  );
}
