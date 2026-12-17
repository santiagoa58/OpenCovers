import { BookmarkPlusIcon, CheckIcon, PencilRulerIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { useNavigation } from "@/components/layout/navigation";
import { viewHref } from "@/components/use-dashboard-navigation";
import { ChoiceButton, ChoiceLink } from "@/components/ui/choice-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { changesText, shortDate } from "@/lib/layout-words";
import { plannedChoices } from "@/lib/layouts";
import { LayoutEditor } from "./layout-editor";
import type { LayoutPick } from "./layout-pick";
import { PlannedLayouts } from "./planned-layouts";
import { UseLayout } from "./use-layout";
import { useLayoutSheet, type LayoutSheetState } from "./use-layout-sheet";

type SheetProps = { venueId: string; view: Layouts; date: string | null; sheet: LayoutSheetState };

/** The normal plan and every layout the restaurant made, with the one that is on marked. */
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
              {isOn && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
                  <CheckIcon aria-hidden="true" className="size-4" />
                  {date ? t("layouts.sheet.onThen") : t("layouts.sheet.on")}
                </span>
              )}
            </ChoiceButton>
          </li>
        );
      })}
    </ul>
  );
}

/** Ways to make a layout of what is on, to change just this time, to make a new one, or to manage them in Settings. */
function LayoutMakers({ view, date, sheet, onClose }: Omit<SheetProps, "venueId"> & { onClose: () => void }) {
  const t = useT();
  const nav = useNavigation();
  const { on } = view;
  return (
    <div className="border-t pt-2">
      {on.changed && (
        <ChoiceButton
          look="quiet"
          icon={BookmarkPlusIcon}
          title={t("layouts.sheet.keep")}
          onClick={() => sheet.setEdit({ kind: "layout", layout: null, from: on.changes })}
        />
      )}
      <ChoiceButton
        look="quiet"
        icon={PencilRulerIcon}
        title={date ? t("layouts.sheet.justDate", { date: shortDate(date) }) : t("layouts.sheet.justNow")}
        hint={t("layouts.sheet.justNowHint")}
        onClick={() => sheet.setEdit({ kind: "time", layoutId: on.layoutId, changes: on.changes, date })}
      />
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
  if (plannedChoices(view).length === 0) return null;
  return (
    <section className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">{t("layouts.sheet.planned")}</h3>
      <PlannedLayouts view={view} tables={[...tables, ...view.extraTables]} readOnly={false} pending={sheet.pending} onDrop={(choice) => void sheet.drop(choice)} />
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
          sheet.setPick(changes);
        }}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {pick ? (
          <UseLayout venueId={venueId} view={view} pick={pick} date={date} onBack={() => sheet.setPick(null)} onDone={onClose} />
        ) : (
          <ChooseLayout venueId={venueId} view={view} date={date} sheet={sheet} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
