import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { SparklesIcon } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Dialog } from "radix-ui";
import { useT } from "@/i18n";
import { DURATION, EASE } from "@/lib/motion";
import { AssistantBar } from "./assistant-bar";
import { PanelActions, type PanelActionsProps } from "./assistant-panel-actions";
import { ASSISTANT_PANEL_ID, ASSISTANT_TOGGLE_ID } from "./panel-ids";
import { useBeside } from "./use-beside";

/**
 * The frame of the assistant. On a wide screen it is a column on the right that leaves the floor plan and the agenda
 * in view and in use (it is not a dialog); on a phone it is a full-height sheet that can be put away as a bar.
 */
export function AssistantPanel({
  open,
  collapsed,
  working,
  waiting,
  onClose,
  onCollapse,
  onExpand,
  onNewChat,
  earlier,
  children,
}: {
  /** Closed, it leaves the way it came: the sheet slides down or out, the column slides back to the right. */
  open: boolean;
  /** Where it covers the screen it can be put away as a bar instead of being closed. A column beside the screen is never. */
  collapsed: boolean;
  /** Whether it is answering, and how many changes wait for the person: what the bar says. */
  working: boolean;
  waiting: number;
  onClose: () => void;
  onCollapse: () => void;
  onExpand: () => void;
  /** Absent while there is nothing to start over from. */
  onNewChat?: () => void;
  /** Absent while there are no earlier chats. */
  earlier?: PanelActionsProps["earlier"];
  children: ReactNode;
}) {
  const t = useT();
  const beside = useBeside();
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // The box to write in takes the focus when there is one; otherwise the panel still has to receive it.
  useEffect(() => {
    if (open && beside && !panel.current?.contains(document.activeElement)) closeButton.current?.focus();
  }, [open, beside]);

  const close = () => {
    onClose();
    // The column leaves the page, so the focus goes back to the button that opened it.
    if (beside) requestAnimationFrame(() => document.getElementById(ASSISTANT_TOGGLE_ID)?.focus());
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) close();
  };

  const actions = <PanelActions beside={beside} onNewChat={onNewChat} earlier={earlier} onCollapse={onCollapse} onClose={close} closeButton={closeButton} />;

  if (!beside) {
    return (
      <>
        <AssistantSheet open={open && !collapsed} onClose={onClose} title={t("assistant.title")} actions={actions}>
          {children}
        </AssistantSheet>
        {open && collapsed && <AssistantBar working={working} waiting={waiting} onExpand={onExpand} onClose={onClose} />}
      </>
    );
  }

  // The column comes in from the right in CSS; it leaves the same way (the way back of `slide-in-from-right-8`), and
  // the page beside it takes the room back once it has gone. Nothing travels with less motion: it fades.
  return (
    <AnimatePresence>
      {open && (
        <m.aside
          key="assistant"
          ref={panel}
          id={ASSISTANT_PANEL_ID}
          aria-labelledby="assistant-panel-title"
          onKeyDown={onKeyDown}
          exit={{ opacity: 0, x: "2rem", pointerEvents: "none", transition: { duration: DURATION.base, ease: EASE.exit } }}
          className="sticky top-0 flex h-dvh w-[400px] max-w-full shrink-0 flex-col border-l bg-background animate-in duration-gentle ease-enter fade-in-0 slide-in-from-right-8 print:hidden"
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b pr-3 pl-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Mark />
              <h2 id="assistant-panel-title" className="truncate text-base font-semibold">
                {t("assistant.title")}
              </h2>
            </div>
            {actions}
          </header>
          {children}
        </m.aside>
      )}
    </AnimatePresence>
  );
}

function Mark() {
  return (
    <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground">
      <SparklesIcon className="size-4" />
    </span>
  );
}

/** On a phone: a sheet over the screen that slides up and back down (with less motion, it fades). */
function AssistantSheet({
  open,
  onClose,
  title,
  actions,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-scrim-sheet backdrop-blur-[2px] fade-in-0 fade-out-0 data-[state=open]:animate-in data-[state=open]:duration-gentle data-[state=open]:ease-enter data-[state=closed]:animate-out data-[state=closed]:duration-base data-[state=closed]:ease-exit max-sm:hidden print:hidden" />
        <Dialog.Content
          id={ASSISTANT_PANEL_ID}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex h-dvh flex-col bg-background outline-none duration-sheet ease-sheet data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-base data-[state=closed]:ease-exit motion-reduce:fade-in-0 motion-reduce:fade-out-0 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=open]:slide-in-from-bottom sm:left-auto sm:w-[420px] sm:border-l sm:shadow-xl sm:data-[state=closed]:slide-out-to-right sm:data-[state=open]:slide-in-from-right print:hidden"
        >
          <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Mark />
              <Dialog.Title className="truncate text-base font-semibold">{title}</Dialog.Title>
            </div>
            {actions}
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
