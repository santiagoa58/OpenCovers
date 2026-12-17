import { useId } from "react";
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
import { FloorCanvas } from "@/components/floor/floor-canvas";
import { nodeKey } from "@/components/floor/canvas-model";
import { FieldMessage } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useT, type Translate } from "@/i18n";
import type { Layouts } from "@/lib/api";
import { ExtraTableDialog } from "./extra-table-dialog";
import { closeTables, joinTables, openTables, separate, setJoinSeats, takeAway } from "./layout-draft";
import { layoutsUsing, titleOf, type LayoutEdit } from "./layout-edit";
import type { LayoutPick } from "./layout-pick";
import { useLayoutEditor, type EditorState } from "./use-layout-editor";

/** The name of the layout. Changes made just for a time have none. */
function EditorName({ editor }: { editor: EditorState }) {
  const t = useT();
  const nameId = useId();
  const { name, setName, saving } = editor;
  const { tried, nameProblem, nameInput } = saving;
  return (
    <div className="space-y-2">
      <Label htmlFor={nameId}>{t("layouts.edit.name")}</Label>
      <Input
        ref={nameInput}
        id={nameId}
        name="name"
        value={name}
        maxLength={100}
        placeholder={t("layouts.edit.namePlaceholder")}
        aria-invalid={(tried && nameProblem !== null) || undefined}
        className="sm:max-w-sm"
        onChange={(event) => setName(event.target.value)}
      />
      {tried && nameProblem && <FieldMessage>{nameProblem}</FieldMessage>}
    </div>
  );
}

/** The room to pick tables in; until the tables are read, a placeholder or what went wrong. */
function EditorRoom({ editor }: { editor: EditorState }) {
  const t = useT();
  const { tablesQuery, items, shown, canvas, moving, picking } = editor.editing;
  const { chosen, last } = picking;
  const arrival = useArrival(tablesQuery.isPending);
  if (tablesQuery.isError && !tablesQuery.data) {
    return <LoadError compact what={t("setup.tables.loadWhat")} error={tablesQuery.error} retrying={tablesQuery.isRefetching} onRetry={() => void tablesQuery.refetch()} />;
  }
  if (!tablesQuery.data) return <Skeleton className="h-[320px] w-full" />;
  return (
    <div className={arrival}>
      <FloorCanvas
        handle={canvas}
        tables={shown}
        items={items}
        mode="edit"
        itemsFixed
        locked={!moving}
        dragToMove
        onPick={picking.pick}
        picked={moving ? [] : chosen}
        selected={moving && last ? nodeKey("table", last) : null}
        onSelect={(key) => {
          const next = shown.find(({ id }) => nodeKey("table", id) === key);
          if (next) picking.selectOnly(next.id);
        }}
        onTableUpdate={(id, to, keys) => {
          // A closed table stays where it is: nothing can be done with it but open it.
          if (shown.find((table) => table.id === id)?.closed) return;
          editor.editing.moves.place(id, to, keys ? `nudge ${id}` : null);
          // A table that was dragged is the one picked, as when it is tapped.
          if (!keys) picking.selectOnly(id);
        }}
      />
    </div>
  );
}

/** Moving the table that was picked, a step at a time. */
function MoveTools({ editor }: { editor: EditorState }) {
  const t = useT();
  const { moves, picking, setMoving } = editor.editing;
  const { table } = picking;
  if (!table) return null;
  return (
    <>
      <p role="status" className="w-full text-sm">
        {t("layouts.edit.moving", { name: table.name })}
      </p>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.left")} onClick={() => moves.nudge(table, -1, 0)}>
        <ArrowLeftIcon aria-hidden="true" />
      </Button>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.right")} onClick={() => moves.nudge(table, 1, 0)}>
        <ArrowRightIcon aria-hidden="true" />
      </Button>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.up")} onClick={() => moves.nudge(table, 0, -1)}>
        <ArrowUpIcon aria-hidden="true" />
      </Button>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.down")} onClick={() => moves.nudge(table, 0, 1)}>
        <ArrowDownIcon aria-hidden="true" />
      </Button>
      <Button variant="outline" size="icon" aria-label={t("layouts.edit.turn")} onClick={() => moves.place(table.id, { rotation: (table.rotation + 90) % 360 })}>
        <RotateCwIcon aria-hidden="true" />
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          setMoving(false);
          editor.editing.picking.markSettled();
        }}
      >
        <CheckIcon aria-hidden="true" />
        {t("layouts.edit.done")}
      </Button>
    </>
  );
}

/** What can be done with the tables that are picked: close, open, join, separate, move, change or remove. */
function PickedTools({ editor }: { editor: EditorState }) {
  const t = useT();
  const { draft, commit, settle, picking, setMoving, extra } = editor.editing;
  const { units, single, isExtra, closed, closable, byId } = picking;
  const namesOf = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? "").join(" + ");
  const join = () => {
    const seats = units.reduce((sum, [first]) => sum + (byId.get(first)?.joined?.seats ?? byId.get(first)?.seats ?? 0), 0);
    settle(joinTables(draft, units.flat(), seats));
  };
  return (
    <>
      <p role="status" className="w-full text-sm">
        <span className="font-semibold">{units.map(namesOf).join(", ")}</span>
        {single && !single.joined && <span className="text-muted-foreground"> · {t("common.seats", { count: single.seats })}</span>}
      </p>
      {single?.joined && <JoinSeats seats={single.joined.seats} onChange={(seats) => commit(setJoinSeats(draft, single.id, seats), `seats ${units[0]?.join()}`)} />}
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
          <Button variant="outline" onClick={() => extra.setExtraForm({ table: draft.extras.find((other) => other.id === single?.id) })}>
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
  );
}

/** With nothing picked: a table to add, and the areas to pick as a whole. */
function IdleTools({ editor }: { editor: EditorState }) {
  const t = useT();
  const { tablesQuery, extra, picking } = editor.editing;
  return (
    <>
      <Button variant="outline" disabled={!tablesQuery.data} onClick={() => extra.setExtraForm({})}>
        <PlusIcon aria-hidden="true" />
        {t("layouts.edit.add")}
      </Button>
      {picking.zones.length > 1 &&
        picking.zones.map((zone) => (
          <Button key={zone} variant="outline" onClick={() => picking.pickArea(zone)}>
            <MousePointerClickIcon aria-hidden="true" />
            {t("layouts.edit.wholeArea", { zone })}
          </Button>
        ))}
    </>
  );
}

/** What can be done now: move the table that was picked, work on the tables that are picked, or add and pick. */
function EditorTools({ editor }: { editor: EditorState }) {
  const { moving, picking } = editor.editing;
  if (moving && picking.table) return <MoveTools editor={editor} />;
  const picked = picking.units.length > 0;
  if (picked) return <PickedTools editor={editor} />;
  return <IdleTools editor={editor} />;
}

/** The label of the button that ends the editing. */
function endLabel(editor: EditorState, t: Translate): string {
  return editor.edit.kind === "time" ? t("layouts.edit.continue") : t("setup.form.saveChanges");
}

/** Undo, cancel, and the button that saves the layout or takes the changes on. */
function EditorFooter({ editor }: { editor: EditorState }) {
  const t = useT();
  const { history, undo, moving } = editor.editing;
  const { pending, save } = editor.saving;
  return (
    <div className="flex items-center gap-2 border-t pt-3">
      <Button variant="ghost" size="icon" aria-label={t("layouts.edit.undo")} title={t("layouts.edit.undo")} disabled={history.length === 0 || pending} onClick={undo}>
        <Undo2Icon aria-hidden="true" />
      </Button>
      {!editor.ready && <p className="min-w-0 text-sm text-muted-foreground max-sm:hidden">{t("layouts.edit.nothing")}</p>}
      <Button variant="outline" className="ml-auto" disabled={pending} onClick={editor.askToLeave}>
        {t("common.cancel")}
      </Button>
      <Button pending={pending} pendingLabel={t("common.saving")} disabled={!editor.ready || moving} onClick={() => void save()}>
        {endLabel(editor, t)}
      </Button>
    </div>
  );
}

/** The table form for an extra table, when one is being added or changed. */
function ExtraTableHost({ editor }: { editor: EditorState }) {
  const { draft, normal, extra } = editor.editing;
  const { extraForm } = extra;
  if (!extraForm) return null;
  return (
    <ExtraTableDialog
      table={extraForm.table}
      spare={draft.extras.filter((other) => !draft.changes.extra.includes(other.id))}
      others={[...normal, ...draft.extras].filter((other) => other.id !== extraForm.table?.id)}
      sharedWith={layoutsUsing(editor.view, editor.edit, extraForm.table?.id)}
      onSave={extra.saveExtra}
      onClose={() => extra.setExtraForm(null)}
    />
  );
}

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
  const editor = useLayoutEditor(venueId, view, edit, onClose, onUse);
  const { failure, leaving, setLeaving } = editor;

  return (
    <Dialog open onOpenChange={(open) => !open && editor.askToLeave()}>
      <DialogContent showCloseButton={false} className="gap-3 sm:max-w-4xl" aria-busy={editor.saving.pending || undefined}>
        <DialogHeader>
          <DialogTitle>{titleOf(edit, t)}</DialogTitle>
          <DialogDescription>{t("layouts.edit.hint")}</DialogDescription>
        </DialogHeader>
        {edit.kind === "layout" && <EditorName editor={editor} />}
        <EditorRoom editor={editor} />

        {/* What can be done now, always in reach of the thumb while the plan scrolls behind it. */}
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 space-y-3 border-t bg-background px-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
          <div data-testid="layout-tools" className="flex min-h-11 flex-wrap items-center gap-2">
            <EditorTools editor={editor} />
          </div>
          <EditorFooter editor={editor} />
        </div>

        <ExtraTableHost editor={editor} />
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
