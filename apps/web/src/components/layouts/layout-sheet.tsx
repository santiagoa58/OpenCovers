import { BookmarkPlusIcon, CheckIcon, PencilRulerIcon, PlusIcon, SettingsIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { useNavigation } from "@/components/layout/navigation";
import { viewHref } from "@/components/use-dashboard-navigation";
import { ChoiceButton, ChoiceLink } from "@/components/ui/choice-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { Layouts, Table } from "@/lib/api";
import { changesText, layoutName, shortDate } from "@/lib/layout-words";
import { plannedChoices } from "@/lib/layouts";
import { LayoutEditor } from "./layout-editor";
import type { LayoutPick } from "./layout-pick";
import { PlannedLayouts } from "./planned-layouts";
import { UseLayout } from "./use-layout";
import { useLayoutSheet, type LayoutSheetState } from "./use-layout-sheet";

type SheetProps = { venueId: string; view: Layouts; date: string | null; sheet: LayoutSheetState };

/** The mark of what is on: now, or on the day the screen plans, which it names. */
function OnMark({ date }: { date: string | null }) {
  const t = useT();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
      <CheckIcon aria-hidden="true" className="size-4" />
      {date ? t("layouts.sheet.onDate", { date: shortDate(date) }) : t("layouts.sheet.on")}
    </span>
  );
}

/**
 * The changes made just for this time, when they are what is on: what they change, and what can be done with them,
 * which is to edit them again, to keep them as a layout, or to remove them.
 */
function ChangesOn({ view, date, sheet, named }: Omit<SheetProps, "venueId"> & { named: Table[] }) {
  const t = useT();
  const { on } = view;
  const choice = view.choices.find((one) => one.id === on.choiceId);
  return (
    <li aria-current="true" className="rounded-lg border border-primary bg-card">
      <div className="flex items-center gap-3 px-4 pt-3 text-sm">
        <p className="min-w-0 flex-1 break-words">
          <span className="block font-medium">{layoutName(view, on.layoutId, true)}</span>
          <span className="block text-muted-foreground">{changesText(on.changes, named)}</span>
        </p>
        <OnMark date={date} />
      </div>
      <div className="p-1">
        <ChoiceButton
          look="quiet"
          icon={PencilRulerIcon}
          title={t("layouts.sheet.editThese")}
          hint={t("layouts.sheet.editTheseHint")}
          disabled={sheet.pending}
          onClick={() => sheet.setEdit({ kind: "time", layoutId: on.layoutId, changes: on.changes, date, choice })}
        />
        <ChoiceButton
          look="quiet"
          icon={BookmarkPlusIcon}
          title={t("layouts.sheet.keep")}
          disabled={sheet.pending}
          onClick={() => sheet.setEdit({ kind: "layout", layout: null, from: on.changes })}
        />
        {choice && <ChoiceButton look="quiet" icon={XIcon} title={t("layouts.sheet.removeThese")} disabled={sheet.pending} onClick={() => void sheet.drop(choice)} />}
      </div>
    </li>
  );
}

/** What is on when it is changes made just for this time, then the normal plan and every layout the restaurant made, with the one that is on marked. */
function LayoutChoices({ venueId, view, date, sheet }: SheetProps) {
  const t = useT();
  const tables = useTables(venueId).data?.tables ?? [];
  const { on } = view;
  const named = [...tables, ...view.extraTables];
  const rows = [
    { id: null, name: t("layouts.normal"), hint: t("layouts.sheet.normalHint") },
    ...view.layouts.map((layout) => ({ id: layout.id, name: layout.name, hint: changesText(layout.changes, named) })),
  ];
  return (
    <ul className="space-y-2">
      {on.changed && <ChangesOn view={view} date={date} sheet={sheet} named={named} />}
      {rows.map((row) => {
        const isOn = !on.changed && on.layoutId === row.id;
        return (
          <li key={row.id ?? "normal"}>
            <ChoiceButton
              title={row.name}
              hint={row.hint}
              disabled={sheet.pending}
              aria-current={isOn ? "true" : undefined}
              className={cn(isOn && "border-primary")}
              onClick={() => sheet.choose(row.id)}
            >
              {isOn && <OnMark date={date} />}
            </ChoiceButton>
          </li>
        );
      })}
    </ul>
  );
}

/** Ways to change the tables just for this time (unless such changes are on, which have their own), to make a new layout, or to manage them in Settings. */
function LayoutMakers({ view, date, sheet, onClose }: Omit<SheetProps, "venueId"> & { onClose: () => void }) {
  const t = useT();
  const nav = useNavigation();
  const { on } = view;
  return (
    <div className="border-t pt-2">
      {!on.changed && (
        <ChoiceButton
          look="quiet"
          icon={PencilRulerIcon}
          title={date ? t("layouts.sheet.justDate", { date: shortDate(date) }) : t("layouts.sheet.justNow")}
          hint={t("layouts.sheet.justNowHint")}
          onClick={() => sheet.setEdit({ kind: "time", layoutId: on.layoutId, changes: on.changes, date })}
        />
      )}
      <ChoiceButton look="quiet" icon={PlusIcon} title={t("layouts.sheet.new")} onClick={() => sheet.setEdit({ kind: "layout", layout: null })} />
      {view.layouts.length > 0 && nav && (
        <ChoiceLink
          look="quiet"
          icon={SettingsIcon}
          title={t("layouts.sheet.manage")}
          href={viewHref("setup", "layouts")}
          onNavigate={() => {
            onClose();
            nav.goTo("setup", "layouts");
          }}
        />
      )}
    </div>
  );
}

/** The layouts that are planned for later, each with a way to take it back. */
function PlannedSection({ venueId, view, sheet }: Pick<SheetProps, "venueId" | "view" | "sheet">) {
  const t = useT();
  const tables = useTables(venueId).data?.tables ?? [];
  // The changes that are on have their own place above, with the way to remove them.
  const shown = view.on.changed ? view.on.choiceId : null;
  if (plannedChoices(view).every((choice) => choice.id === shown)) return null;
  return (
    <section className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">{t("layouts.sheet.planned")}</h3>
      <PlannedLayouts view={view} tables={[...tables, ...view.extraTables]} readOnly={false} pending={sheet.pending} onDrop={(choice) => void sheet.drop(choice)} shown={shown} />
    </section>
  );
}

/** The first step: which layout to put on, and the ways to make another. */
function ChooseLayout({ venueId, view, date, sheet, onClose }: SheetProps & { onClose: () => void }) {
  const t = useT();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("layouts.sheet.title")}</DialogTitle>
        <DialogDescription>{date ? t("layouts.sheet.date", { date: shortDate(date) }) : t("layouts.sheet.now")}</DialogDescription>
      </DialogHeader>
      {sheet.failure && <InlineAlert reveal={sheet.failure}>{sheet.failure}</InlineAlert>}
      <LayoutChoices venueId={venueId} view={view} date={date} sheet={sheet} />
      <LayoutMakers view={view} date={date} sheet={sheet} onClose={onClose} />
      <PlannedSection venueId={venueId} view={view} sheet={sheet} />
    </>
  );
}

/**
 * Choosing the layout: the normal plan, one the restaurant made, or changes just for this time. `date` is the day the
 * screen is planning; without it the choice is for now.
 */
export function LayoutSheet({ venueId, view, date, onClose }: { venueId: string; view: Layouts; date: string | null; onClose: () => void }) {
  const sheet = useLayoutSheet(venueId, view, date, onClose);
  const { pick, edit } = sheet;

  if (edit) {
    return (
      <LayoutEditor
        venueId={venueId}
        view={view}
        edit={edit}
        onClose={() => sheet.setEdit(null)}
        onUse={(changes: LayoutPick) => {
          sheet.setEdit(null);
          sheet.setPick(changes, edit.kind === "time" ? edit.choice : undefined);
        }}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {pick ? (
          <UseLayout venueId={venueId} view={view} pick={pick} edited={sheet.edited} date={date} onBack={() => sheet.setPick(null)} onDone={onClose} />
        ) : (
          <ChooseLayout venueId={venueId} view={view} date={date} sheet={sheet} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
