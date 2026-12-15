import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { SparklesIcon, SquarePenIcon, XIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

export const ASSISTANT_PANEL_ID = "assistant-panel";
export const ASSISTANT_TOGGLE_ID = "assistant-toggle";

/** From this width the panel sits beside the screen; below it, it is a sheet over the screen. */
const BESIDE = "(min-width: 640px)";

function useBeside(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia?.(BESIDE);
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(BESIDE).matches ?? true,
  );
}

/**
 * The frame of the assistant. On a wide screen it is a column on the right that leaves the floor plan and the agenda
 * in view and in use (it is not a dialog); on a phone it is a full-height sheet.
 */
export function AssistantPanel({
  onClose,
  onNewChat,
  children,
}: {
  onClose: () => void;
  /** Absent while there is nothing to start over from. */
  onNewChat?: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const beside = useBeside();
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // The box to write in takes the focus when there is one; otherwise the panel still has to receive it.
  useEffect(() => {
    if (beside && !panel.current?.contains(document.activeElement)) closeButton.current?.focus();
  }, [beside]);

  const close = () => {
    onClose();
    // The column leaves the page, so the focus goes back to the button that opened it.
    if (beside) requestAnimationFrame(() => document.getElementById(ASSISTANT_TOGGLE_ID)?.focus());
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) close();
  };

  const actions = (
    <div className="flex items-center gap-1">
      {onNewChat && (
        <Button variant="ghost" size="sm" onClick={onNewChat}>
          <SquarePenIcon aria-hidden="true" />
          {t("assistant.newChat")}
        </Button>
      )}
      {beside ? (
        <Button ref={closeButton} variant="ghost" size="icon-sm" aria-label={t("assistant.close")} onClick={close}>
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

  const mark = (
    <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground">
      <SparklesIcon className="size-4" />
    </span>
  );

  if (!beside) {
    return (
      <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
        <Dialog.Portal>
          <Dialog.Content
            id={ASSISTANT_PANEL_ID}
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex h-dvh flex-col bg-background outline-none duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom print:hidden"
          >
            <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4">
              <div className="flex min-w-0 items-center gap-2.5">
                {mark}
                <Dialog.Title className="truncate text-base font-semibold">{t("assistant.title")}</Dialog.Title>
              </div>
              {actions}
            </header>
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <aside
      ref={panel}
      id={ASSISTANT_PANEL_ID}
      aria-labelledby="assistant-panel-title"
      onKeyDown={onKeyDown}
      className="fixed inset-y-0 right-0 z-30 flex h-dvh w-[400px] max-w-full shrink-0 flex-col border-l bg-background shadow-xl duration-200 animate-in slide-in-from-right-8 fade-in-0 xl:sticky xl:top-0 xl:z-auto xl:shadow-none print:hidden"
    >
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b pr-3 pl-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {mark}
          <h2 id="assistant-panel-title" className="truncate text-base font-semibold">
            {t("assistant.title")}
          </h2>
        </div>
        {actions}
      </header>
      {children}
    </aside>
  );
}
