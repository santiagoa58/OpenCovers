import type { Ref } from "react";
import { Redo2Icon, Undo2Icon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useSeatingStore } from "@/stores/seating-store";
import type { PlanScreen } from "./use-plan-screen";

/** What the plan is waiting for: the engine's answer, what is left to settle, or that everything fits. */
function StatusDetail({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, unknown, left, withoutTable } = screen;
  if (unknown) return null;
  if (!state.fresh) return state.checkError ? null : <span className="block text-muted-foreground">{t("seating.checking")}</span>;
  const toSettle = left > 0;
  if (toSettle) return <span className="block text-destructive">{t("seating.toSettle", { count: left })}</span>;
  // Saved all the same: they keep their reservation and wait for a table, in the agenda and on the floor too.
  const without = withoutTable > 0;
  if (without) {
    const text = state.changed.length ? t("seating.savedWithout", { count: withoutTable }) : t("seating.stillWithout", { count: withoutTable });
    return <span className="block text-warning">{text}</span>;
  }
  const needsTable = state.needTable > 0;
  if (needsTable) return <span className="block text-warning">{t("layouts.need", { count: state.needTable })}</span>;
  return state.changed.length > 0 ? <span className="block text-success">{t("seating.fits")}</span> : null;
}

/** How many changes the plan holds, with what it is waiting for under it. */
function PlanStatus({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, unknown, edits } = screen;
  const { changed } = state;
  const headline = changed.length ? t("seating.changes", { count: changed.length }) : t("seating.noChanges");
  return (
    <p ref={edits.statusRef} tabIndex={-1} className="min-w-0 text-sm outline-none" role="status" data-testid="plan-status">
      <span className={cn("font-semibold", unknown && "text-warning")}>{unknown ? t("seating.unknown.status") : headline}</span>
      <StatusDetail screen={screen} />
    </p>
  );
}

/** Undo and redo of the steps made in the plan. */
function History({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { key, entry } = screen.state;
  const { undo, redo } = useSeatingStore.getState();
  // What was said about the plan was about the plan before the step: it goes with it.
  const step = (go: (key: string) => void) => () => {
    go(key);
    screen.suggesting.clear();
  };
  return (
    <div className="ml-auto flex items-center gap-1">
      <Button variant="ghost" size="icon" aria-label={t("seating.undo")} disabled={screen.locked || entry.past.length === 0} onClick={step(undo)}>
        <Undo2Icon />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t("seating.redo")} disabled={screen.locked || entry.future.length === 0} onClick={step(redo)}>
        <Redo2Icon />
      </Button>
    </div>
  );
}

/** Saving is always in sight. While something is left to fix it waits, and the button beside it leads there. */
function SaveButtons({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, applying, view, locked, toSettle, left, showNext } = screen;
  // New parties are reservations to be made: the button says so, with how many.
  const created = state.changed.filter((row) => !row.stored).length;
  if (locked) {
    return (
      <Button pending={applying.sending} pendingLabel={t("seating.applying")} onClick={() => void applying.again()}>
        {t("seating.unknown.again")}
      </Button>
    );
  }
  return (
    <>
      {toSettle.length > 0 && (
        <Button variant="outline" onClick={showNext}>
          {t("seating.showNext")}
        </Button>
      )}
      <Button
        disabled={state.changed.length === 0 || !state.fresh || left > 0}
        onClick={() => {
          applying.clearFailure();
          view.setDialog("review");
        }}
      >
        {created > 0 ? t("seating.book", { count: created }) : t("seating.review")}
      </Button>
    </>
  );
}

/** Above the bottom bar of a phone, so the state of the plan and the way out are always in reach. */
export function PlanStatusBar({ screen, barRef }: { screen: PlanScreen; barRef?: Ref<HTMLDivElement> }) {
  const idle = screen.state.changed.length === 0 && !screen.locked;
  return (
    <div
      ref={barRef}
      data-testid="plan-bar"
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border bg-background/95 p-2 pl-3 shadow-lg backdrop-blur lg:bottom-4"
    >
      <PlanStatus screen={screen} />
      <History screen={screen} />
      {/* With nothing to save, a phone keeps the room: the line above already says so. */}
      <div className={cn("flex items-center gap-2 max-sm:basis-full max-sm:*:flex-1", idle && "max-sm:hidden")}>
        <SaveButtons screen={screen} />
      </div>
    </div>
  );
}
