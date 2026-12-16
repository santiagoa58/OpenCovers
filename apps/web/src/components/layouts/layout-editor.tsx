import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BanIcon,
  CheckIcon,
  CombineIcon,
  MinusIcon,
  MousePointerClickIcon,
  MoveIcon,
  PencilIcon,
  PlusIcon,
  RotateCwIcon,
  SplitIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FloorCanvas, type FloorCanvasHandle, nodeKey } from "@/components/floor/floor-canvas";
import { freeSpot, GRID_SNAP } from "@/components/floor/geometry";
import { FieldMessage } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { FloorLayout, LayoutChanges, Layouts, Table } from "@/lib/api";
import { shortDate } from "@/lib/layout-words";
import { extrasInUse, NO_CHANGES, tablesIn, withOwnExtras } from "@/lib/layouts";
import { ExtraTableDialog } from "./extra-table-dialog";
import { closeTables, joinTables, type LayoutDraft, moveTable, openTables, putOut, separate, setJoinSeats, takeAway, unitOf } from "./layout-draft";
import type { LayoutPick } from "./use-layout";

/** What is edited: a layout (`null` for a new one, which can start `from` changes), or changes just for a time. */
export type LayoutEdit =
  | { kind: "layout"; layout: FloorLayout | null; from?: LayoutChanges }
  | { kind: "time"; layoutId: string | null; changes: LayoutChanges; date: string | null };

// A table is drawn in a square of this side, whatever its shape.
const TABLE_NODE = 80;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The room as a layout has it. Tables are picked with a tap, several at once or a whole area, and then closed, joined
 * or moved. The normal floor plan is never touched. Nothing is saved until the button at the foot is pressed.
 */
export function LayoutEditor({
  venueId,
  view,
  edit,
  onClose,
  onUse,
}: {
  venueId: string;
  view: Layouts;
  edit: LayoutEdit;
  onClose: () => void;
  /** Takes changes made just for a time on to the question of how long. */
  onUse?: (pick: LayoutPick) => void;
}) {
  const t = useT();
  const nameId = useId();
  const tablesQuery = useTables(venueId);
  const itemsQuery = useFloorItems(venueId);
  const items = itemsQuery.data?.items ?? [];
  const actions = useLayoutActions(venueId);
  const [seen, setSeen] = useState(view);
  const [start] = useState<LayoutDraft>(() => ({
    changes: edit.kind === "time" ? edit.changes : (edit.layout?.changes ?? edit.from ?? NO_CHANGES),
    extras: view.extraTables,
  }));
  const startName = edit.kind === "layout" ? (edit.layout?.name ?? "") : "";
  const [draft, setDraft] = useState(start);
  const [history, setHistory] = useState<LayoutDraft[]>([]);
  const lastStep = useRef<string | null>(null);
  const [name, setName] = useState(startName);
  const [tried, setTried] = useState(false);
  const [moving, setMoving] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  // What was picked has been dealt with: it stays marked, and the next tap starts again.
  const settled = useRef(false);
  const [extraForm, setExtraForm] = useState<{ table?: Table } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const canvas = useRef<FloorCanvasHandle>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const reveal = useRef<string | null>(null);

  const normal = useMemo(() => (tablesQuery.data?.tables ?? []).filter((table) => !table.layoutOnly), [tablesQuery.data]);
  const shown = useMemo(() => tablesIn(draft.changes, normal, draft.extras), [draft, normal]);
  const byId = new Map(shown.map((table) => [table.id, table]));
  const namesOf = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? "").join(" + ");
  // The tables picked, and the last one tapped, which is the one that moves.
  const chosen = picked.filter((id) => byId.has(id));
  const last = chosen.at(-1);
  const table = last ? byId.get(last) : undefined;
  const units = [...new Map(chosen.map((id) => [unitOf(draft, id)[0], unitOf(draft, id)])).values()];
  const single = units.length === 1 ? table : undefined;
  const isExtra = single !== undefined && draft.changes.extra.includes(single.id);
  const closed = chosen.filter((id) => byId.get(id)?.closed);
  const closable = chosen.filter((id) => !byId.get(id)?.closed && !draft.changes.extra.includes(id));
  const zones = [...new Set(shown.map(({ zone }) => zone).filter(Boolean))];

  const changed = !same(draft, start);
  const dirty = changed || name.trim() !== startName;
  const nameProblem =
    edit.kind === "time"
      ? null
      : !name.trim()
        ? t("layouts.edit.nameMissing")
        : view.layouts.some((layout) => layout.id !== edit.layout?.id && layout.name.toLowerCase() === name.trim().toLowerCase())
          ? t("layouts.edit.nameTaken")
          : null;
  // A new layout that is the same as the normal plan, or changes for a time that change nothing, are not worth keeping.
  const ready = edit.kind === "time" ? changed : edit.layout ? dirty : !same(draft.changes, NO_CHANGES);

  // A new table may be outside the part of the plan on the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs once the plan has drawn the table.
  useEffect(() => {
    if (!reveal.current) return;
    canvas.current?.reveal(nodeKey("table", reveal.current));
    reveal.current = null;
  }, [shown]);

  /** `step` names a run of small moves, which is undone as one. */
  function commit(next: LayoutDraft, step: string | null = null) {
    if (step === null || step !== lastStep.current) setHistory([...history, draft]);
    lastStep.current = step;
    setDraft(next);
    setFailure(null);
  }

  /** A change of the tables that are picked. */
  function settle(next: LayoutDraft) {
    commit(next);
    settled.current = true;
  }

  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    lastStep.current = null;
    setDraft(previous);
    setHistory(history.slice(0, -1));
    setMoving(false);
    settled.current = true;
  }

  function pick(id: string) {
    const unit = unitOf(draft, id);
    if (settled.current) setPicked(unit);
    else if (chosen.includes(id)) setPicked(chosen.filter((other) => !unit.includes(other)));
    else setPicked([...chosen, ...unit.filter((other) => other !== id), id]);
    settled.current = false;
  }

  function pickArea(zone: string) {
    const ids = shown.filter((other) => other.zone === zone).flatMap((other) => unitOf(draft, other.id));
    setPicked([...new Set(ids)]);
    settled.current = false;
    canvas.current?.reveal(nodeKey("table", ids[0]));
  }

  function join() {
    const seats = units.reduce((sum, [first]) => sum + (byId.get(first)?.joined?.seats ?? byId.get(first)?.seats ?? 0), 0);
    settle(joinTables(draft, units.flat(), seats));
  }

  function place(id: string, to: { x?: number; y?: number; rotation?: number }, step: string | null = null) {
    const now = byId.get(id);
    const home = draft.changes.extra.includes(id) ? draft.extras.find((extra) => extra.id === id) : normal.find((other) => other.id === id);
    if (now && home) commit(moveTable(draft, home, { x: now.posX, y: now.posY, rotation: now.rotation, ...to }), step);
  }

  const nudge = (x: number, y: number) =>
    table && place(table.id, { x: Math.max(0, table.posX + x * GRID_SNAP), y: Math.max(0, table.posY + y * GRID_SNAP) }, `nudge ${table.id}`);

  function saveExtra(saved: Table) {
    const editing = extraForm?.table;
    setExtraForm(null);
    if (editing) {
      commit({ ...draft, extras: draft.extras.map((extra) => (extra.id === saved.id ? saved : extra)) });
      return;
    }
    let added = saved;
    if (!draft.extras.some((extra) => extra.id === saved.id)) {
      const area = canvas.current?.visibleArea() ?? { x: 0, y: 0, width: 480, height: 480 };
      const taken = [
        ...shown.map((other) => ({ x: other.posX, y: other.posY, width: TABLE_NODE, height: TABLE_NODE })),
        ...items.map((item) => ({ x: item.posX, y: item.posY, width: item.width, height: item.height })),
      ];
      const spot = freeSpot(area, { width: TABLE_NODE, height: TABLE_NODE }, taken);
      added = { ...saved, posX: spot.x, posY: spot.y };
    }
    commit(putOut(draft, added));
    reveal.current = added.id;
    setPicked([added.id]);
    settled.current = true;
  }

  async function save() {
    setTried(true);
    if (nameProblem) {
      nameInput.current?.focus();
      return;
    }
    const { changes, extras } = draft;
    if (edit.kind === "time") {
      onUse?.({ layoutId: edit.layoutId, changes, extraTables: withOwnExtras(view.extraTables, start.extras, extras).filter((extra) => changes.extra.includes(extra.id)) });
      return;
    }
    const layout: FloorLayout = { id: edit.layout?.id ?? crypto.randomUUID(), name: name.trim(), changes };
    const part = (current: Layouts) => current.layouts.find((other) => other.id === layout.id);
    const make = (current: Layouts) => {
      const layouts = part(current) ? current.layouts.map((other) => (other.id === layout.id ? layout : other)) : [...current.layouts, layout];
      const own = withOwnExtras(current.extraTables, start.extras, extras);
      return { layouts, schedules: current.schedules, extraTables: extrasInUse({ layouts, choices: current.choices }, own) };
    };
    setFailure(null);
    const result = await actions.saveEdit(
      { seen, view, part, make },
      () => t(edit.layout ? "layouts.edit.saved" : "layouts.edit.savedNew", { name: layout.name }),
    );
    if ("failure" in result) {
      setFailure(result.failure);
      if (result.theirs) setSeen(result.theirs);
    } else onClose();
  }

  const title =
    edit.kind === "time"
      ? edit.date
        ? t("layouts.edit.dateTitle", { date: shortDate(edit.date) })
        : t("layouts.edit.nowTitle")
      : edit.layout
        ? t("layouts.edit.title", { name: edit.layout.name })
        : t("layouts.edit.newTitle");
  const askToLeave = () => (dirty ? setLeaving(true) : onClose());
  const failed = tablesQuery.isError && !tablesQuery.data;

  return (
    <Dialog open onOpenChange={(open) => !open && askToLeave()}>
      <DialogContent showCloseButton={false} className="gap-3 sm:max-w-4xl" aria-busy={actions.pending || undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("layouts.edit.hint")}</DialogDescription>
        </DialogHeader>
        {edit.kind === "layout" && (
          <div className="space-y-2">
            <Label htmlFor={nameId}>{t("layouts.edit.name")}</Label>
            <Input
              ref={nameInput}
              id={nameId}
              value={name}
              maxLength={100}
              placeholder={t("layouts.edit.namePlaceholder")}
              aria-invalid={(tried && nameProblem !== null) || undefined}
              className="sm:max-w-sm"
              onChange={(event) => setName(event.target.value)}
            />
            {tried && nameProblem && <FieldMessage>{nameProblem}</FieldMessage>}
          </div>
        )}

        {failed ? (
          <LoadError compact what={t("setup.tables.loadWhat")} error={tablesQuery.error} retrying={tablesQuery.isRefetching} onRetry={() => void tablesQuery.refetch()} />
        ) : !tablesQuery.data ? (
          <Skeleton className="h-[320px] w-full" />
        ) : (
          <FloorCanvas
            handle={canvas}
            tables={shown}
            items={items}
            mode="edit"
            itemsFixed
            locked={!moving}
            onPick={pick}
            picked={moving ? [] : chosen}
            selected={moving && last ? nodeKey("table", last) : null}
            onSelect={(key) => {
              const next = shown.find(({ id }) => nodeKey("table", id) === key);
              if (next) setPicked([next.id]);
            }}
            onTableUpdate={(id, to, keys) => place(id, to, keys ? `nudge ${id}` : null)}
          />
        )}

        {/* What can be done now, always in reach of the thumb while the plan scrolls behind it. */}
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 space-y-3 border-t bg-background px-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
          <div data-testid="layout-tools" className="flex min-h-11 flex-wrap items-center gap-2">
            {moving && table ? (
              <>
                <p role="status" className="w-full text-sm">
                  {t("layouts.edit.moving", { name: table.name })}
                </p>
                <Button variant="outline" size="icon" aria-label={t("layouts.edit.left")} onClick={() => nudge(-1, 0)}>
                  <ArrowLeftIcon aria-hidden="true" />
                </Button>
                <Button variant="outline" size="icon" aria-label={t("layouts.edit.right")} onClick={() => nudge(1, 0)}>
                  <ArrowRightIcon aria-hidden="true" />
                </Button>
                <Button variant="outline" size="icon" aria-label={t("layouts.edit.up")} onClick={() => nudge(0, -1)}>
                  <ArrowUpIcon aria-hidden="true" />
                </Button>
                <Button variant="outline" size="icon" aria-label={t("layouts.edit.down")} onClick={() => nudge(0, 1)}>
                  <ArrowDownIcon aria-hidden="true" />
                </Button>
                <Button variant="outline" size="icon" aria-label={t("layouts.edit.turn")} onClick={() => place(table.id, { rotation: (table.rotation + 90) % 360 })}>
                  <RotateCwIcon aria-hidden="true" />
                </Button>
                <Button variant="secondary" onClick={() => { setMoving(false); settled.current = true; }}>
                  <CheckIcon aria-hidden="true" />
                  {t("layouts.edit.done")}
                </Button>
              </>
            ) : units.length > 0 ? (
              <>
                <p role="status" className="w-full text-sm">
                  <span className="font-semibold">{units.map(namesOf).join(", ")}</span>
                  {single && !single.joined && <span className="text-muted-foreground"> · {t("common.seats", { count: single.seats })}</span>}
                </p>
                {single?.joined && (
                  <JoinSeats seats={single.joined.seats} onChange={(seats) => commit(setJoinSeats(draft, single.id, seats), `seats ${units[0].join()}`)} />
                )}
                {closable.length > 0 && (
                  <Button variant="outline" onClick={() => settle(closeTables(draft, closable))}>
                    <BanIcon aria-hidden="true" />
                    {t("layouts.edit.close")}
                  </Button>
                )}
                {closed.length > 0 && (
                  <Button variant="outline" onClick={() => settle(openTables(draft, closed))}>
                    <CheckIcon aria-hidden="true" />
                    {t("layouts.edit.open")}
                  </Button>
                )}
                {units.length > 1 && closed.length === 0 && (
                  <Button variant="outline" onClick={join}>
                    <CombineIcon aria-hidden="true" />
                    {t("layouts.edit.join")}
                  </Button>
                )}
                {single?.joined && (
                  <Button variant="outline" onClick={() => settle(separate(draft, single.id))}>
                    <SplitIcon aria-hidden="true" />
                    {t("layouts.edit.separate")}
                  </Button>
                )}
                {single && !single.closed && (
                  <Button variant="outline" onClick={() => setMoving(true)}>
                    <MoveIcon aria-hidden="true" />
                    {t("layouts.edit.move")}
                  </Button>
                )}
                {isExtra && (
                  <>
                    <Button variant="outline" onClick={() => setExtraForm({ table: draft.extras.find((extra) => extra.id === single?.id) })}>
                      <PencilIcon aria-hidden="true" />
                      {t("layouts.edit.extra")}
                    </Button>
                    <Button variant="outline" onClick={() => single && settle(takeAway(draft, single.id))}>
                      <Trash2Icon aria-hidden="true" />
                      {t("layouts.edit.remove")}
                    </Button>
                  </>
                )}
              </>
            ) : (
              <>
                <Button variant="outline" disabled={!tablesQuery.data} onClick={() => setExtraForm({})}>
                  <PlusIcon aria-hidden="true" />
                  {t("layouts.edit.add")}
                </Button>
                {zones.length > 1 &&
                  zones.map((zone) => (
                    <Button key={zone} variant="outline" onClick={() => pickArea(zone)}>
                      <MousePointerClickIcon aria-hidden="true" />
                      {t("layouts.edit.wholeArea", { zone })}
                    </Button>
                  ))}
              </>
            )}
          </div>
          <div className="flex items-center gap-2 border-t pt-3">
            <Button variant="ghost" size="icon" aria-label={t("layouts.edit.undo")} title={t("layouts.edit.undo")} disabled={history.length === 0 || actions.pending} onClick={undo}>
              <Undo2Icon aria-hidden="true" />
            </Button>
            {!ready && <p className="min-w-0 text-sm text-muted-foreground max-sm:hidden">{t("layouts.edit.nothing")}</p>}
            <Button variant="outline" className="ml-auto" disabled={actions.pending} onClick={askToLeave}>
              {t("common.cancel")}
            </Button>
            <Button disabled={!ready || moving || actions.pending} onClick={() => void save()}>
              {actions.pending ? t("common.saving") : edit.kind === "time" ? t("layouts.edit.continue") : t("setup.form.saveChanges")}
            </Button>
          </div>
        </div>

        {extraForm && (
          <ExtraTableDialog
            table={extraForm.table}
            spare={draft.extras.filter((extra) => !draft.changes.extra.includes(extra.id))}
            others={[...normal, ...draft.extras].filter((other) => other.id !== extraForm.table?.id)}
            sharedWith={
              extraForm.table
                ? view.layouts
                    .filter((layout) => layout.id !== (edit.kind === "layout" ? edit.layout?.id : undefined) && layout.changes.extra.includes(extraForm.table?.id ?? ""))
                    .map((layout) => layout.name)
                : []
            }
            onSave={saveExtra}
            onClose={() => setExtraForm(null)}
          />
        )}
        <ConfirmDialog
          open={leaving}
          title={t("layouts.edit.discardTitle")}
          description={t("layouts.edit.discardBody")}
          confirmLabel={t("layouts.edit.discard")}
          keepLabel={t("layouts.edit.keep")}
          onConfirm={onClose}
          onClose={() => setLeaving(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** How many a join seats, which the restaurant knows better than a sum does: chairs at the ends, a leg in the way. */
function JoinSeats({ seats, onChange }: { seats: number; onChange: (seats: number) => void }) {
  const t = useT();
  const id = useId();
  return (
    <div className="flex items-center gap-1">
      <Label htmlFor={id} className="mr-1">
        {t("layouts.edit.seats")}
      </Label>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.seatsFewer")} disabled={seats <= 1} onClick={() => onChange(seats - 1)}>
        <MinusIcon aria-hidden="true" />
      </Button>
      <output id={id} className="min-w-8 text-center text-sm font-semibold tabular-nums">
        {seats}
      </output>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.seatsMore")} onClick={() => onChange(seats + 1)}>
        <PlusIcon aria-hidden="true" />
      </Button>
    </div>
  );
}
