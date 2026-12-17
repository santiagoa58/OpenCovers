import { cn } from "cn";
import { ArrowDownIcon, ArrowUpIcon, CalendarClockIcon, EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/inline-alert";
import { LoadError } from "@/components/load-error";
import { Group, SettingsCard } from "@/components/setup/form-parts";
import { Button } from "@/components/ui/button";
import { ChoiceButton } from "@/components/ui/choice-button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { FloorLayout, Layouts, LayoutSchedule, Table } from "@/lib/api";
import { changesText, layoutName, scheduleText } from "@/lib/layout-words";
import { plannedChoices } from "@/lib/layouts";
import { LayoutEditor } from "./layout-editor";
import { NeedTableNotice } from "./need-table";
import { PlannedLayouts } from "./planned-layouts";
import { ScheduleForm } from "./schedule-form";
import { comesOn, useLayoutList, type LayoutListState } from "./use-layout-list";

/** One layout with its changes, and for somebody who may edit it the ways to edit, schedule or delete it. */
function LayoutItem({ layout, named, readOnly, list }: { layout: FloorLayout; named: Table[]; readOnly: boolean; list: LayoutListState }) {
  const t = useT();
  return (
    <li className="flex items-center gap-2 rounded-lg border bg-background py-2 pr-1 pl-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium break-words">{layout.name}</p>
        <p className="text-muted-foreground">{changesText(layout.changes, named)}</p>
      </div>
      {!readOnly && (
        <>
          <Button variant="ghost" size="icon" aria-label={t("layouts.list.editNamed", { name: layout.name })} disabled={list.pending} onClick={() => list.setEdit({ kind: "layout", layout })}>
            <PencilIcon aria-hidden="true" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("layouts.list.more", { name: layout.name })} disabled={list.pending}>
                <EllipsisIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="max-sm:min-h-11" onSelect={() => list.setScheduling({ layout, schedule: null })}>
                <CalendarClockIcon aria-hidden="true" />
                {t("layouts.list.schedule")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" className="max-sm:min-h-11" onSelect={() => list.setDeleting(layout)}>
                <Trash2Icon aria-hidden="true" />
                {t("layouts.list.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </li>
  );
}

/** One schedule: a button to change it with arrows to order it, or only its words for somebody who can only view. */
function ScheduleItem({ schedule, index, view, readOnly, list }: { schedule: LayoutSchedule; index: number; view: Layouts; readOnly: boolean; list: LayoutListState }) {
  const t = useT();
  const layout = view.layouts.find((other) => other.id === schedule.layoutId);
  const name = layoutName(view, schedule.layoutId);
  const when = scheduleText(schedule);
  if (readOnly || !layout) {
    return (
      <li className="rounded-lg border px-3 py-2 text-sm">
        <p className="font-medium">{name}</p>
        <p className="text-muted-foreground">{when}</p>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-1">
      <ChoiceButton
        chevron
        title={name}
        hint={when}
        aria-label={t("layouts.list.editSchedule", { name, when })}
        disabled={list.pending}
        onClick={() => list.setScheduling({ layout, schedule })}
      />
      {view.schedules.length > 1 && (
        <>
          <Button variant="ghost" size="icon" aria-label={t("layouts.list.up", { name, when })} disabled={index === 0 || list.pending} onClick={() => list.shift(view, index, index - 1)}>
            <ArrowUpIcon aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t("layouts.list.down", { name, when })} disabled={index === view.schedules.length - 1 || list.pending} onClick={() => list.shift(view, index, index + 1)}>
            <ArrowDownIcon aria-hidden="true" />
          </Button>
        </>
      )}
    </li>
  );
}

/** The layouts and their schedules once they are read, with the dialogs to change them. */
function LayoutListBody({ venueId, view, readOnly, list }: { venueId: string; view: Layouts; readOnly: boolean; list: LayoutListState }) {
  const t = useT();
  const tables = useTables(venueId).data?.tables ?? [];
  const named = [...tables, ...view.extraTables];
  const { deleting } = list;
  return (
    <>
      {list.failure && <InlineAlert reveal={list.failure}>{list.failure}</InlineAlert>}
      <NeedTableNotice days={view.needTable} />
      {view.layouts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("layouts.list.empty")}</p>
      ) : (
        <ul className="space-y-2">
          {view.layouts.map((layout) => (
            <LayoutItem key={layout.id} layout={layout} named={named} readOnly={readOnly} list={list} />
          ))}
        </ul>
      )}
      {view.schedules.length > 0 && (
        <Group title={t("layouts.list.schedules")} description={view.schedules.length > 1 ? t("layouts.list.schedulesHint") : undefined}>
          <ol className="space-y-2">
            {view.schedules.map((schedule, index) => (
              <ScheduleItem key={schedule.id} schedule={schedule} index={index} view={view} readOnly={readOnly} list={list} />
            ))}
          </ol>
        </Group>
      )}
      {plannedChoices(view).length > 0 && (
        <Group title={t("layouts.sheet.planned")}>
          <PlannedLayouts view={view} tables={named} readOnly={readOnly} pending={list.pending} onDrop={(choice) => void list.drop(view, choice)} />
        </Group>
      )}
      {list.edit && <LayoutEditor venueId={venueId} view={view} edit={list.edit} onClose={() => list.setEdit(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title={t("layouts.list.deleteTitle", { name: deleting?.name ?? "" })}
        description={t(deleting && comesOn(view, deleting) ? "layouts.list.deleteUsed" : "layouts.list.deleteBody")}
        confirmLabel={t("layouts.list.delete")}
        keepLabel={t("common.cancel")}
        pending={list.pending}
        onConfirm={() => deleting && void list.remove(view, deleting)}
        onClose={() => list.setDeleting(null)}
      />
      {list.scheduling && (
        <ScheduleForm venueId={venueId} view={view} layout={list.scheduling.layout} schedule={list.scheduling.schedule} onClose={() => list.setScheduling(null)} />
      )}
    </>
  );
}

/** Until the layouts are read: a placeholder, or what went wrong with reading them. */
function LayoutListPending({ layouts }: { layouts: ReturnType<typeof useLayouts> }) {
  const t = useT();
  if (!layouts.isError) return <Skeleton className="h-24 w-full" />;
  return <LoadError compact what={t("layouts.loadWhat")} error={layouts.error} retrying={layouts.isRefetching} onRetry={() => void layouts.refetch()} />;
}

/** The restaurant's floor layouts in Settings, with when each comes on by itself. Someone who can only view reads them. */
export function LayoutList({ venueId, readOnly }: { venueId: string; readOnly: boolean }) {
  const t = useT();
  const layouts = useLayouts(venueId);
  const list = useLayoutList(venueId);
  const view = layouts.data;
  const arrival = useArrival(layouts.isPending);
  const add = (
    <Button variant="outline" onClick={() => list.setEdit({ kind: "layout", layout: null })}>
      <PlusIcon aria-hidden="true" />
      {t("layouts.list.add")}
    </Button>
  );

  return (
    <SettingsCard id="settings-layouts" title={t("layouts.list.title")} description={t("layouts.list.description")} action={view && !readOnly ? add : undefined}>
      {view ? (
        // One box with the card's own spacing, which fades in where the placeholder stood.
        <div className={cn("space-y-6", arrival)}>
          <LayoutListBody venueId={venueId} view={view} readOnly={readOnly} list={list} />
        </div>
      ) : (
        <LayoutListPending layouts={layouts} />
      )}
    </SettingsCard>
  );
}
