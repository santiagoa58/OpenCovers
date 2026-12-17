import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRightIcon, EllipsisIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { cn } from "cn";
import { Seats } from "@/components/form-parts";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { Table as TableInfo } from "@/lib/api";
import { ANCHOR } from "./form-anchor";
import { RemoveTableDialog } from "./remove-table-dialog";
import { TableFormDialog } from "./table-form-dialog";
import { useRemoveTable } from "./use-remove-table";

/** One group per area, in the order the areas first appear, the tables of each by name. */
function groupByArea(tables: TableInfo[]) {
  const byArea = new Map<string, TableInfo[]>();
  for (const tb of tables) byArea.set(tb.zone ?? "", [...(byArea.get(tb.zone ?? "") ?? []), tb]);
  return [...byArea.entries()].map(
    ([zone, list]) => [zone, [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))] as const,
  );
}

/** One table as a small tile, so many fit side by side; what can be done with it is behind its menu. */
function TableTile({ table, canEdit, onEdit, onRemove }: { table: TableInfo; canEdit: boolean; onEdit: () => void; onRemove: () => void }) {
  const t = useT();
  return (
    <li className={cn("flex min-w-0 items-center gap-2 rounded-lg border bg-background pl-3", canEdit ? "py-1 pr-1" : "py-2 pr-3")}>
      <span className="min-w-0 truncate font-medium">{table.name}</span>
      <Seats count={table.seats} className="shrink-0 text-sm text-muted-foreground" />
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="ml-auto shrink-0" aria-label={t("setup.row.more", { name: table.name })}>
              <EllipsisIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem className="max-sm:min-h-11" onSelect={onEdit}>
              <PencilIcon aria-hidden="true" />
              {t("setup.row.menuEdit")}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" className="max-sm:min-h-11" onSelect={onRemove}>
              <Trash2Icon aria-hidden="true" />
              {t("common.remove")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** One area and its tables. Its heading folds it away, so a room with many areas stays short. */
function TableArea({ zone, list, canEdit, onEdit, onRemove }: {
  zone: string;
  list: readonly TableInfo[];
  canEdit: boolean;
  onEdit: (table: TableInfo) => void;
  onRemove: (table: TableInfo) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const name = zone || t("setup.tables.noZone");
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section data-testid="setup-table-area" aria-label={name}>
        <CollapsibleTrigger className="flex min-h-10 w-full flex-wrap items-center gap-x-2 rounded-lg text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <ChevronRightIcon className={cn("size-4 text-muted-foreground transition-transform duration-base", open && "rotate-90")} aria-hidden="true" />
          <span className="font-semibold">{name}</span>
          <span className="text-muted-foreground">
            {t("setup.tables.areaSummary", {
              tables: t("setup.tables.count", { count: list.length }),
              seats: t("common.seats", { count: list.reduce((sum, tb) => sum + tb.seats, 0) }),
            })}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent className="animate-reveal">
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 pt-1">
            {list.map((tb) => (
              <TableTile key={tb.id} table={tb} canEdit={canEdit} onEdit={() => onEdit(tb)} onRemove={() => onRemove(tb)} />
            ))}
          </ul>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

function TableList({ venueId, canEdit, onEdit, onRemove }: {
  venueId: string;
  canEdit: boolean;
  onEdit: (table: TableInfo) => void;
  onRemove: (table: TableInfo) => void;
}) {
  const t = useT();
  const { data, isPending, error, isRefetching, refetch } = useTables(venueId);
  // Extra tables belong to the floor layouts, not to the normal plan.
  const tables = (data?.tables ?? []).filter((table) => !table.layoutOnly);
  if (isPending) return <Skeleton className="h-24 w-full" />;
  if (!data) return <LoadError compact what={t("setup.tables.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
  if (tables.length === 0) return <p className="text-sm text-muted-foreground">{t("setup.tables.empty")}</p>;
  return (
    <div className="space-y-3">
      {groupByArea(tables).map(([zone, list]) => (
        <TableArea key={zone} zone={zone} list={list} canEdit={canEdit} onEdit={onEdit} onRemove={onRemove} />
      ))}
    </div>
  );
}

export function TablesSection({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TableInfo | null>(null);
  const { removing, setRemoving, inUse, setInUse, remove } = useRemoveTable(venueId, queryClient);

  return (
    <Card id="settings-tables" className={ANCHOR}>
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.tables.title")}</CardTitle>
          <CardDescription>{t("setup.tables.description")}</CardDescription>
        </div>
        {canEdit && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <PlusIcon className="size-4" /> {t("setup.tables.add")}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <TableList
          venueId={venueId}
          canEdit={canEdit}
          onEdit={(table) => {
            setEditing(table);
            setOpen(true);
          }}
          onRemove={(table) => {
            setInUse(null);
            setRemoving(table);
          }}
        />
      </CardContent>
      <RemoveTableDialog
        open={removing !== null}
        name={removing?.name}
        inUse={inUse}
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
      <TableFormDialog venueId={venueId} open={open} onOpenChange={setOpen} initial={editing} />
    </Card>
  );
}
