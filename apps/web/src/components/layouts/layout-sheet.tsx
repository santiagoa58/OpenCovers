import { useState } from "react";
import { BookmarkPlusIcon, CheckIcon, PencilRulerIcon, PlusIcon, SettingsIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { LayoutChoice, Layouts } from "@/lib/api";
import { changesText, layoutName, onNowText, plannedText, shortDate } from "@/lib/layout-words";
import { LayoutEditor, type LayoutEdit } from "./layout-editor";
import { UseLayout, type LayoutPick } from "./use-layout";

/**
 * Choosing the layout: the normal plan, one the restaurant made, or changes just for this time. `date` is the day the
 * screen is planning; without it the choice is for now.
 */
export function LayoutSheet({ venueId, view, date, onClose }: { venueId: string; view: Layouts; date: string | null; onClose: () => void }) {
  const t = useT();
  const nav = useNavigation();
  const actions = useLayoutActions(venueId);
  const tables = useTables(venueId).data?.tables ?? [];
  const [pick, setPick] = useState<LayoutPick | null>(null);
  const [edit, setEdit] = useState<LayoutEdit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { on } = view;
  const named = [...tables, ...view.extraTables];
  const later = view.choices.filter((choice) => Date.parse(choice.startsAt) > Date.now());

  async function drop(choice: LayoutChoice) {
    setFailure(null);
    const planned = Date.parse(choice.startsAt) > Date.now();
    const result = await actions.drop(choice.id, view.version, (after) =>
      planned ? t("layouts.said.plannedGone", { name: layoutName(view, choice.layoutId, Boolean(choice.changes)), date: plannedText(choice) }) : onNowText(after),
    );
    if ("failure" in result) setFailure(result.failure);
    else if (!planned) onClose();
  }

  function choose(layoutId: string | null) {
    const chosen = view.choices.find((choice) => choice.id === on.choiceId);
    // What would be on anyway needs no choice of its own: the one that is on now ends, and it comes back.
    if (!date && chosen && on.otherwise && !on.otherwise.changed && on.otherwise.layoutId === layoutId) void drop(chosen);
    else setPick({ layoutId });
  }

  if (edit) {
    return (
      <LayoutEditor
        venueId={venueId}
        view={view}
        edit={edit}
        onClose={() => setEdit(null)}
        onUse={(changes) => {
          setEdit(null);
          setPick(changes);
        }}
      />
    );
  }

  const rows = [{ id: null, name: t("layouts.normal"), hint: t("layouts.sheet.normalHint") }, ...view.layouts.map((layout) => ({ id: layout.id, name: layout.name, hint: changesText(layout.changes, named) }))];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {pick ? (
          <UseLayout venueId={venueId} view={view} pick={pick} date={date} onBack={() => setPick(null)} onDone={onClose} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("layouts.sheet.title")}</DialogTitle>
              <DialogDescription>{date ? t("layouts.sheet.date", { date: shortDate(date) }) : t("layouts.sheet.now")}</DialogDescription>
            </DialogHeader>
            {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
            <ul className="space-y-2">
              {rows.map((row) => {
                const isOn = !on.changed && on.layoutId === row.id;
                return (
                  <li key={row.id ?? "normal"}>
                    <ChoiceButton
                      title={row.name}
                      hint={row.hint}
                      disabled={actions.pending}
                      aria-current={isOn ? "true" : undefined}
                      className={cn(isOn && "border-primary")}
                      onClick={() => choose(row.id)}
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

            <div className="border-t pt-2">
              {on.changed && (
                <ChoiceButton
                  look="quiet"
                  icon={BookmarkPlusIcon}
                  title={t("layouts.sheet.keep")}
                  onClick={() => setEdit({ kind: "layout", layout: null, from: on.changes })}
                />
              )}
              <ChoiceButton
                look="quiet"
                icon={PencilRulerIcon}
                title={date ? t("layouts.sheet.justDate", { date: shortDate(date) }) : t("layouts.sheet.justNow")}
                hint={t("layouts.sheet.justNowHint")}
                onClick={() => setEdit({ kind: "time", layoutId: on.layoutId, changes: on.changes, date })}
              />
              <ChoiceButton look="quiet" icon={PlusIcon} title={t("layouts.sheet.new")} onClick={() => setEdit({ kind: "layout", layout: null })} />
              {view.layouts.length > 0 && nav && (
                <ChoiceButton
                  look="quiet"
                  icon={SettingsIcon}
                  title={t("layouts.sheet.manage")}
                  onClick={() => {
                    onClose();
                    nav.goTo("setup", "layouts");
                  }}
                />
              )}
            </div>

            {later.length > 0 && (
              <section className="border-t pt-4">
                <h3 className="text-sm font-semibold">{t("layouts.sheet.planned")}</h3>
                <ul>
                  {later.map((choice) => {
                    const name = layoutName(view, choice.layoutId, Boolean(choice.changes));
                    const when = plannedText(choice);
                    return (
                      <li key={choice.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          <span className="font-medium">{name}</span> <span className="text-muted-foreground">{when}</span>
                        </span>
                        <Button variant="ghost" size="icon" disabled={actions.pending} aria-label={t("layouts.sheet.drop", { name, date: when })} onClick={() => void drop(choice)}>
                          <XIcon aria-hidden="true" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
