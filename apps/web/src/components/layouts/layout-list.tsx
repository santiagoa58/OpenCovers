import { useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, CalendarClockIcon, EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/inline-alert";
import { LoadError } from "@/components/load-error";
import { Group, SettingsCard } from "@/components/setup/form-parts";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useLayoutActions, useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { FloorLayout, Layouts, LayoutSchedule } from "@/lib/api";
import { changesText, layoutName, scheduleText } from "@/lib/layout-words";
import { extrasInUse } from "@/lib/layouts";
import { LayoutEditor, type LayoutEdit } from "./layout-editor";
import { NeedTableNotice } from "./need-table";
import { ScheduleForm } from "./schedule-form";

/** The restaurant's floor layouts in Settings, with when each comes on by itself. Someone who can only view reads them. */
export function LayoutList({ venueId, readOnly }: { venueId: string; readOnly: boolean }) {
  const t = useT();
  const layouts = useLayouts(venueId);
  const tables = useTables(venueId).data?.tables ?? [];
  const actions = useLayoutActions(venueId);
  const [edit, setEdit] = useState<LayoutEdit | null>(null);
  const [scheduling, setScheduling] = useState<{ layout: FloorLayout; schedule: LayoutSchedule | null } | null>(null);
  const [deleting, setDeleting] = useState<FloorLayout | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const view = layouts.data;

  async function save(current: Layouts, change: Partial<Pick<Layouts, "layouts" | "schedules">>, said: string) {
    setFailure(null);
    const next = { layouts: current.layouts, schedules: current.schedules, ...change };
    const extraTables = extrasInUse({ layouts: next.layouts, choices: current.choices }, current.extraTables);
    const result = await actions.save({ expectedVersion: current.version, ...next, extraTables }, () => said);
    if ("failure" in result) setFailure(result.failure);
  }

  const comesOn = (current: Layouts, { id }: FloorLayout) =>
    current.on.layoutId === id || [...current.schedules, ...current.choices].some((entry) => entry.layoutId === id);

  async function remove(current: Layouts, layout: FloorLayout) {
    await save(
      current,
      { layouts: current.layouts.filter((other) => other.id !== layout.id), schedules: current.schedules.filter((schedule) => schedule.layoutId !== layout.id) },
      t("layouts.list.deleted", { name: layout.name }),
    );
    setDeleting(null);
  }

  function shift(current: Layouts, from: number, to: number) {
    const schedules = [...current.schedules];
    schedules.splice(to, 0, ...schedules.splice(from, 1));
    void save(current, { schedules }, t("layouts.list.ordered"));
  }

  const add = (
    <Button variant="outline" onClick={() => setEdit({ kind: "layout", layout: null })}>
      <PlusIcon aria-hidden="true" />
      {t("layouts.list.add")}
    </Button>
  );

  return (
    <SettingsCard id="settings-layouts" title={t("layouts.list.title")} description={t("layouts.list.description")} action={view && !readOnly ? add : undefined}>
      {!view ? (
        layouts.isError ? (
          <LoadError compact what={t("layouts.loadWhat")} error={layouts.error} retrying={layouts.isRefetching} onRetry={() => void layouts.refetch()} />
        ) : (
          <Skeleton className="h-24 w-full" />
        )
      ) : (
        <>
          {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
          <NeedTableNotice days={view.needTable} />
          {view.layouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("layouts.list.empty")}</p>
          ) : (
            <ul className="space-y-2">
              {view.layouts.map((layout) => (
                <li key={layout.id} className="flex items-center gap-2 rounded-lg border bg-background py-2 pr-1 pl-3">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium break-words">{layout.name}</p>
                    <p className="text-muted-foreground">{changesText(layout.changes, [...tables, ...view.extraTables])}</p>
                  </div>
                  {!readOnly && (
                    <>
                      <Button variant="ghost" size="icon" aria-label={t("layouts.list.editNamed", { name: layout.name })} disabled={actions.pending} onClick={() => setEdit({ kind: "layout", layout })}>
                        <PencilIcon aria-hidden="true" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={t("layouts.list.more", { name: layout.name })} disabled={actions.pending}>
                            <EllipsisIcon aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem className="max-sm:min-h-11" onSelect={() => setScheduling({ layout, schedule: null })}>
                            <CalendarClockIcon aria-hidden="true" />
                            {t("layouts.list.schedule")}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" className="max-sm:min-h-11" onSelect={() => setDeleting(layout)}>
                            <Trash2Icon aria-hidden="true" />
                            {t("layouts.list.delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {view.schedules.length > 0 && (
            <Group title={t("layouts.list.schedules")} description={view.schedules.length > 1 ? t("layouts.list.schedulesHint") : undefined}>
              <ol className="space-y-2">
                {view.schedules.map((schedule, index) => {
                  const layout = view.layouts.find((other) => other.id === schedule.layoutId);
                  const name = layoutName(view, schedule.layoutId);
                  const when = scheduleText(schedule);
                  if (readOnly || !layout) {
                    return (
                      <li key={schedule.id} className="rounded-lg border px-3 py-2 text-sm">
                        <p className="font-medium">{name}</p>
                        <p className="text-muted-foreground">{when}</p>
                      </li>
                    );
                  }
                  return (
                    <li key={schedule.id} className="flex items-center gap-1">
                      <ChoiceButton
                        chevron
                        title={name}
                        hint={when}
                        aria-label={t("layouts.list.editSchedule", { name, when })}
                        disabled={actions.pending}
                        onClick={() => setScheduling({ layout, schedule })}
                      />
                      {view.schedules.length > 1 && (
                        <>
                          <Button variant="ghost" size="icon" aria-label={t("layouts.list.up", { name, when })} disabled={index === 0 || actions.pending} onClick={() => shift(view, index, index - 1)}>
                            <ArrowUpIcon aria-hidden="true" />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={t("layouts.list.down", { name, when })} disabled={index === view.schedules.length - 1 || actions.pending} onClick={() => shift(view, index, index + 1)}>
                            <ArrowDownIcon aria-hidden="true" />
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            </Group>
          )}
          {edit && <LayoutEditor venueId={venueId} view={view} edit={edit} onClose={() => setEdit(null)} />}
          <ConfirmDialog
            open={deleting !== null}
            title={t("layouts.list.deleteTitle", { name: deleting?.name ?? "" })}
            description={t(deleting && comesOn(view, deleting) ? "layouts.list.deleteUsed" : "layouts.list.deleteBody")}
            confirmLabel={t("layouts.list.delete")}
            keepLabel={t("common.cancel")}
            pending={actions.pending}
            onConfirm={() => deleting && void remove(view, deleting)}
            onClose={() => setDeleting(null)}
          />
          {scheduling && <ScheduleForm venueId={venueId} view={view} layout={scheduling.layout} schedule={scheduling.schedule} onClose={() => setScheduling(null)} />}
        </>
      )}
    </SettingsCard>
  );
}
