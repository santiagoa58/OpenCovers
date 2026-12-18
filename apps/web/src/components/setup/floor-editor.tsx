import { useState, type Ref } from "react";
import { MoveIcon } from "lucide-react";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { FloorCanvas } from "@/components/floor/floor-canvas";
import type { FloorCanvasHandle } from "@/components/floor/canvas-model";
import { FloorAddMenu } from "./floor-add-menu";
import { FloorArrangeBar } from "./floor-arrange-bar";
import { useFloorDraftStore } from "./floor-draft";
import type { Table } from "@/lib/api";
import { TableFormDialog } from "./table-form-dialog";
import { useFloorData } from "./use-floor-data";
import type { useFloorEdits } from "./use-floor-edits";
import { useFloorArrange } from "./use-floor-arrange";

function FloorEditorHeader({ arranging, readOnly, ready, saving, addRef, startRef, onAdd, onStart }: {
  arranging: boolean;
  readOnly: boolean;
  ready: boolean;
  saving: boolean;
  addRef: Ref<HTMLButtonElement>;
  startRef: Ref<HTMLButtonElement>;
  onAdd: (type: string) => void;
  onStart: () => void;
}) {
  const t = useT();
  return (
    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0 space-y-1">
        <CardTitle>{t("setup.floor.title")}</CardTitle>
        <CardDescription>{arranging ? t("floor.arrange.how") : t(readOnly ? "floor.arrange.descriptionRead" : "floor.arrange.description")}</CardDescription>
      </div>
      {arranging && <FloorAddMenu buttonRef={addRef} disabled={!ready || saving} onAdd={onAdd} />}
      {!arranging && !readOnly && (
        <Button ref={startRef} className="w-full sm:w-auto" disabled={!ready} onClick={onStart}>
          <MoveIcon aria-hidden="true" />
          {t("floor.arrange.start")}
        </Button>
      )}
    </CardHeader>
  );
}

/** The plan itself, or the error or placeholder that stands in for it until the tables and pieces have loaded. */
function FloorPlanBody({ loadError, ready, canvasRef, shown, locked, selected, onSelect, onPick, edits }: {
  loadError: ReturnType<typeof useFloorData>["loadError"];
  ready: boolean;
  canvasRef: Ref<FloorCanvasHandle>;
  shown: ReturnType<typeof useFloorData>["shown"];
  locked: boolean;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onPick?: (tableId: string) => void;
  edits: ReturnType<typeof useFloorEdits>;
}) {
  const t = useT();
  if (loadError) return <LoadError compact what={t(loadError.what)} error={loadError.error} retrying={loadError.retrying} onRetry={loadError.retry} />;
  if (!ready) return <Skeleton className="h-[480px] w-full" />;
  return (
    <FloorCanvas
      handle={canvasRef}
      tables={shown.tables}
      items={shown.items}
      mode="edit"
      locked={locked}
      selected={selected}
      onSelect={onSelect}
      onPick={onPick}
      onTableUpdate={edits.moveTable}
      onItemUpdate={edits.movePiece}
      onDeleteItem={edits.removePiece}
    />
  );
}

/** The table a tap on the plan opens in the Edit table dialog. The dialog keeps its table while it closes. */
function useEditTable(tables: Table[] | undefined) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Table | null>(null);
  const edit = (tableId: string) => {
    setEditing(tables?.find((table) => table.id === tableId) ?? null);
    setOpen(true);
  };
  return { edit, dialog: { open, onOpenChange: setOpen, initial: editing } };
}

/**
 * The floor plan in Settings. It is a picture until "Arrange the floor" is pressed. Arranging changes a draft,
 * never the venue: Save layout sends it, Cancel drops it. Read only, it stays a picture: only an admin may arrange.
 * While it is a picture, a tap on a table of an admin's plan edits that table, as in the list of Tables.
 */
export function FloorEditor({ venueId, readOnly = false }: { venueId: string; readOnly?: boolean }) {
  const t = useT();
  const plan = useFloorData(venueId, readOnly);
  const { ready, loadError, session, arranging, count, shown } = plan;
  const a = useFloorArrange(venueId, plan);
  const editTable = useEditTable(plan.tables);

  return (
    <Card ref={a.refs.card} className="scroll-mt-4">
      <FloorEditorHeader
        arranging={arranging}
        readOnly={readOnly}
        ready={ready}
        saving={a.saving !== null}
        addRef={a.refs.add}
        startRef={a.refs.start}
        onAdd={a.edits.addPiece}
        onStart={() => useFloorDraftStore.getState().start(venueId)}
      />
      <CardContent>
        {/* Always on the page, so a screen reader hears that arranging has started and what is not saved. */}
        <p role="status" className="sr-only">
          {a.status}
        </p>
        <FloorPlanBody
          loadError={loadError}
          ready={ready}
          canvasRef={a.refs.canvas}
          shown={shown}
          locked={!arranging || a.saving !== null}
          selected={a.selected}
          onSelect={a.setSelected}
          // TODO(setup): A table can be edited (name, seats, area, shape) only while not arranging. While arranging, a
          // tap only selects it, so a wrong seat count seen then needs Cancel, which drops the moves. Offer Edit on the selection.
          onPick={arranging || readOnly ? undefined : editTable.edit}
          edits={a.edits}
        />
        {arranging && (
          <FloorArrangeBar
            barRef={a.refs.bar}
            status={a.status}
            failure={a.failure}
            count={count}
            saving={a.saving}
            canUndo={(session?.history.length ?? 0) > 0}
            onUndo={a.undo}
            onCancel={() => (count > 0 ? a.setConfirmDiscard(true) : a.leave())}
            onSave={() => void a.save()}
          />
        )}
      </CardContent>
      <TableFormDialog venueId={venueId} {...editTable.dialog} />
      <ConfirmDialog
        open={a.confirmDiscard}
        title={t("floor.arrange.discardTitle", { count })}
        description={t("floor.arrange.discardBody")}
        confirmLabel={t("floor.arrange.discardConfirm")}
        keepLabel={t("floor.arrange.discardKeep")}
        onConfirm={a.leave}
        onClose={() => a.setConfirmDiscard(false)}
      />
    </Card>
  );
}
