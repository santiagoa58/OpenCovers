import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDownIcon, LoaderCircleIcon, MoveIcon, PlusIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import { toast } from "@/lib/toast";
import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { FloorCanvas, nodeKey, type FloorCanvasHandle } from "@/components/floor/floor-canvas";
import { FloorItemShape } from "@/components/floor/floor-item-shape";
import { freeSpot, type PlanRect } from "@/components/floor/geometry";
import { useTables } from "@/hooks/use-tables";
import { useFloorItems } from "@/hooks/use-floor-items";
import { api, type FloorItem, type Table } from "@/lib/api";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";
import { SaveBar } from "./form-parts";
import {
  EMPTY_DRAFT,
  applyDraft,
  changedFields,
  countChanges,
  isNewPiece,
  newPieceKey,
  placeOfPiece,
  placeOfTable,
  pruneDraft,
  useFloorDraftStore,
  without,
  type LayoutDraft,
  type PiecePlace,
  type Place,
} from "./floor-draft";

// A table is drawn in a square of this side, whatever its shape.
const TABLE_NODE = 80;
// Where a new piece goes when the plan cannot say what part of it is on the screen.
const DEFAULT_VIEW: PlanRect = { x: 0, y: 0, width: 480, height: 480 };
const UNSAVED_TOAST = "floor-layout-unsaved";

/**
 * The floor plan in Settings. It is a picture until "Arrange the floor" is pressed. Arranging changes a draft,
 * never the venue: Save layout sends it, Cancel drops it. Read only, it stays a picture: only an admin may arrange.
 */
export function FloorEditor({ venueId, readOnly = false }: { venueId: string; readOnly?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const tablesQuery = useTables(venueId);
  const itemsQuery = useFloorItems(venueId);
  // The normal plan: extra tables are placed in the layouts that use them.
  const tables = useMemo(() => tablesQuery.data?.tables.filter((table) => !table.layoutOnly), [tablesQuery.data]);
  const items = itemsQuery.data?.items;
  const ready = tables !== undefined && items !== undefined;
  const failed = tablesQuery.isError && !tables ? tablesQuery : itemsQuery.isError && !items ? itemsQuery : null;

  const session = useFloorDraftStore((state) => state.sessions[venueId]);
  const store = useFloorDraftStore;
  const arranging = session !== undefined && !readOnly;
  const draft = useMemo(
    () => (session && ready ? pruneDraft(session.draft, tables, items) : (session?.draft ?? EMPTY_DRAFT)),
    [session, ready, tables, items],
  );
  const count = countChanges(draft);
  const shown = useMemo(() => applyDraft(draft, tables ?? [], items ?? []), [draft, tables, items]);

  const [selected, setSelected] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [failure, setFailure] = useState<{ saved: number; left: number; reason: string } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<FloorCanvasHandle>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const revealRef = useRef<string | null>(null);

  // A layout left unsaved on another tab or screen is still here on return. The editor is at the foot of a long
  // page, so while its bar is off the screen a notice says so and leads to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Said once, when the editor comes on the page.
  useEffect(() => {
    const left = store.getState().sessions[venueId];
    const unsaved = left ? countChanges(left.draft) : 0;
    const remind = () =>
      toast.warning(t("floor.arrange.resumed", { count: unsaved }), {
        id: UNSAVED_TOAST,
        duration: 10_000,
        action: {
          label: t("floor.arrange.show"),
          onClick: () => cardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        },
      });
    let watcher: IntersectionObserver | undefined;
    if (unsaved > 0 && barRef.current && typeof IntersectionObserver !== "undefined") {
      watcher = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) {
          toast.dismiss(UNSAVED_TOAST);
          watcher?.disconnect();
        } else remind();
      });
      watcher.observe(barRef.current);
    } else if (unsaved > 0) remind();
    return () => {
      watcher?.disconnect();
      toast.dismiss(UNSAVED_TOAST);
      // Arranging that changed nothing is not worth keeping: on return the plan is a picture again.
      const now = store.getState().sessions[venueId];
      if (now && countChanges(now.draft) === 0) store.getState().end(venueId);
    };
  }, [venueId]);

  // The button that was pressed leaves the page with the change of state, so the focus goes to the one that takes
  // its place. Not on arrival: a draft that was waiting must not pull the focus down the page.
  const wasArranging = useRef(arranging);
  useEffect(() => {
    if (wasArranging.current === arranging) return;
    wasArranging.current = arranging;
    (arranging ? addRef : startRef).current?.focus({ preventScroll: true });
  }, [arranging]);

  // A new piece may have landed outside the part of the plan that is on the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs after the plan has drawn the newly selected piece.
  useEffect(() => {
    if (!selected || revealRef.current !== selected) return;
    revealRef.current = null;
    canvasRef.current?.reveal(selected);
  }, [selected, shown]);

  const commit = (next: LayoutDraft, step: string | null = null) => {
    if (!ready) return;
    setFailure(null);
    store.getState().change(venueId, pruneDraft(next, tables, items), step);
  };

  const moveTable = (tableId: string, layout: Partial<Place>, keys?: boolean) => {
    const saved = tables?.find((table) => table.id === tableId);
    if (!saved) return;
    const place = { ...(draft.tables[tableId] ?? placeOfTable(saved)), ...layout };
    commit({ ...draft, tables: { ...draft.tables, [tableId]: place } }, keys ? nodeKey("table", tableId) : null);
  };

  const movePiece = (itemId: string, layout: Partial<PiecePlace>, keys?: boolean) => {
    const step = keys ? nodeKey("item", itemId) : null;
    if (isNewPiece(itemId)) {
      commit({ ...draft, added: draft.added.map((piece) => (piece.key === itemId ? { ...piece, ...layout } : piece)) }, step);
      return;
    }
    const saved = items?.find((item) => item.id === itemId);
    if (!saved) return;
    const place = { ...(draft.pieces[itemId] ?? placeOfPiece(saved)), ...layout };
    commit({ ...draft, pieces: { ...draft.pieces, [itemId]: place } }, step);
  };

  const removePiece = (itemId: string) => {
    setSelected(null);
    if (isNewPiece(itemId)) commit({ ...draft, added: draft.added.filter((piece) => piece.key !== itemId) });
    else commit({ ...draft, pieces: without(draft.pieces, itemId), removed: [...draft.removed, itemId] });
  };

  const addPiece = (type: string) => {
    const config = FLOOR_ITEM_TYPES[type];
    if (!config) return;
    const size = { width: config.width, height: config.height };
    const view = canvasRef.current?.visibleArea(barRef.current?.getBoundingClientRect().top) ?? DEFAULT_VIEW;
    const taken = [
      ...shown.tables.map((table) => ({ x: table.posX, y: table.posY, width: TABLE_NODE, height: TABLE_NODE })),
      ...shown.items.map((item) => ({ x: item.posX, y: item.posY, width: item.width, height: item.height })),
    ];
    const key = newPieceKey();
    commit({ ...draft, added: [...draft.added, { key, type, label: config.label, ...freeSpot(view, size, taken), rotation: 0, ...size }] });
    revealRef.current = nodeKey("item", key);
    setSelected(nodeKey("item", key));
  };

  const leave = () => {
    setConfirmDiscard(false);
    setFailure(null);
    setSelected(null);
    toast.dismiss(UNSAVED_TOAST);
    store.getState().end(venueId);
  };

  // The draft is sent one request at a time: tables, moved pieces, removed pieces, then new pieces. Each thing that
  // is saved leaves the draft at once, so after a failure the draft holds exactly what is still to be saved.
  const save = async () => {
    if (!ready || saving || count === 0) return;
    const total = count;
    let done = 0;
    let rest = draft;
    let adding = false;
    const keep = (next: LayoutDraft, saved = true) => {
      rest = next;
      if (saved) done += 1;
      store.getState().replace(venueId, next);
      setSaving({ done, total });
    };
    const setTables = (change: (list: Table[]) => Table[]) =>
      queryClient.setQueryData<{ tables: Table[] }>(["tables", venueId], (old) => (old ? { ...old, tables: change(old.tables) } : old));
    const setItems = (list: FloorItem[]) => queryClient.setQueryData<{ items: FloorItem[] }>(["floor-items", venueId], { items: list });
    setFailure(null);
    setSaving({ done, total });
    try {
      for (const [id, place] of Object.entries(draft.tables)) {
        const saved = tables.find((table) => table.id === id);
        if (!saved) continue;
        await api.updateTableLayout(venueId, id, changedFields(place, placeOfTable(saved)));
        setTables((list) => list.map((table) => (table.id === id ? { ...table, posX: place.x, posY: place.y, rotation: place.rotation } : table)));
        keep({ ...rest, tables: without(rest.tables, id) });
      }
      for (const [id, place] of Object.entries(draft.pieces)) {
        const saved = items.find((item) => item.id === id);
        if (!saved) continue;
        setItems((await api.updateFloorItemLayout(venueId, id, changedFields(place, placeOfPiece(saved)))).items);
        keep({ ...rest, pieces: without(rest.pieces, id) });
      }
      for (const id of draft.removed) {
        setItems((await api.deleteFloorItem(venueId, id)).items);
        keep({ ...rest, removed: rest.removed.filter((other) => other !== id) });
      }
      for (const piece of draft.added) {
        adding = true;
        const before = new Set((queryClient.getQueryData<{ items: FloorItem[] }>(["floor-items", venueId])?.items ?? []).map((item) => item.id));
        const made = await api.addFloorItem(venueId, { type: piece.type, label: piece.label, width: piece.width, height: piece.height });
        const created = made.items.find((item) => !before.has(item.id)) ?? made.items[made.items.length - 1];
        setItems(made.items);
        const added = rest.added.filter((other) => other.key !== piece.key);
        if (!created) {
          keep({ ...rest, added });
          continue;
        }
        // The piece now exists, where the engine put it. Until it is placed it is a saved piece that has still to
        // be moved, so a failure here leaves that one move in the draft and no second copy is made on Retry.
        const { key: _key, type: _type, label: _label, ...place } = piece;
        keep({ ...rest, added, pieces: { ...rest.pieces, [created.id]: place } }, false);
        setSelected((now) => (now === nodeKey("item", piece.key) ? nodeKey("item", created.id) : now));
        setItems((await api.updateFloorItemLayout(venueId, created.id, { x: place.x, y: place.y, rotation: place.rotation })).items);
        keep({ ...rest, pieces: without(rest.pieces, created.id) });
      }
      toast.success(t("floor.arrange.saved"));
      leave();
    } catch (err) {
      const fallback = adding ? t("setup.floor.addFailed") : t("floor.arrange.failedReason");
      setFailure({ saved: done, left: total - done, reason: errorMessage(err, fallback) });
    } finally {
      setSaving(null);
      for (const key of ["tables", "floor", "floor-items"]) void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  const status = !arranging
    ? ""
    : failure
      ? `${failure.saved > 0 ? t("floor.arrange.failedSome", { count: failure.saved }) : t("floor.arrange.failedNone")} ${t("floor.arrange.failedLeft", { count: failure.left })} ${failure.reason}`
      : count > 0
        ? t("floor.arrange.pending", { count })
        : t("floor.arrange.nothingYet");

  return (
    <Card ref={cardRef} className="scroll-mt-4">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          <CardTitle>{t("setup.floor.title")}</CardTitle>
          <CardDescription>{arranging ? t("floor.arrange.how") : t("floor.arrange.description")}</CardDescription>
        </div>
        {arranging ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button ref={addRef} variant="outline" className="w-full sm:w-auto" disabled={!ready || saving !== null}>
                <PlusIcon aria-hidden="true" />
                {t("setup.floor.addElement")}
                <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {Object.entries(FLOOR_ITEM_TYPES).map(([type, config]) => (
                <DropdownMenuItem key={type} className="gap-3 max-sm:min-h-11" onSelect={() => addPiece(type)}>
                  <span aria-hidden="true" className="flex h-6 w-9 shrink-0 items-center justify-center">
                    <span className="block" style={previewSize(config)}>
                      <FloorItemShape type={type} />
                    </span>
                  </span>
                  {config.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          !readOnly && (
            <Button ref={startRef} className="w-full sm:w-auto" disabled={!ready} onClick={() => store.getState().start(venueId)}>
              <MoveIcon aria-hidden="true" />
              {t("floor.arrange.start")}
            </Button>
          )
        )}
      </CardHeader>
      <CardContent>
        {/* Always on the page, so a screen reader hears that arranging has started and what is not saved. */}
        <p role="status" className="sr-only">
          {status}
        </p>
        {failed ? (
          <LoadError compact what={t(failed === tablesQuery ? "setup.tables.loadWhat" : "floor.loadWhat")} error={failed.error} retrying={failed.isRefetching} onRetry={() => void failed.refetch()} />
        ) : !ready ? (
          <Skeleton className="h-[480px] w-full" />
        ) : (
          <FloorCanvas
            handle={canvasRef}
            tables={shown.tables}
            items={shown.items}
            mode="edit"
            locked={!arranging || saving !== null}
            selected={selected}
            onSelect={setSelected}
            onTableUpdate={moveTable}
            onItemUpdate={movePiece}
            onDeleteItem={removePiece}
          />
        )}
        {arranging && (
          <SaveBar>
            <div ref={barRef} data-testid="floor-arrange-bar" className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <p aria-hidden="true" className={failure ? "flex min-w-0 items-start gap-2 text-sm text-destructive" : count > 0 ? "flex min-w-0 items-center gap-2 text-sm font-medium" : "min-w-0 text-sm text-muted-foreground"}>
                {failure ? (
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                ) : (
                  count > 0 && <span className="size-2 shrink-0 rounded-full bg-warning" />
                )}
                <span>{status}</span>
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("floor.arrange.undo")}
                  title={t("floor.arrange.undo")}
                  disabled={saving !== null || (session?.history.length ?? 0) === 0}
                  onClick={() => {
                    setSelected(null);
                    store.getState().undo(venueId);
                  }}
                >
                  <Undo2Icon aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 sm:flex-none"
                  disabled={saving !== null}
                  onClick={() => (count > 0 ? setConfirmDiscard(true) : leave())}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="button" className="flex-1 sm:flex-none" disabled={saving !== null || count === 0} onClick={() => void save()}>
                  {saving && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
                  {saving
                    ? t("floor.arrange.saving", { done: Math.min(saving.done + 1, saving.total), total: saving.total })
                    : failure
                      ? t("floor.arrange.retry")
                      : t("floor.arrange.save")}
                </Button>
              </div>
            </div>
          </SaveBar>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmDiscard}
        title={t("floor.arrange.discardTitle", { count })}
        description={t("floor.arrange.discardBody")}
        confirmLabel={t("floor.arrange.discardConfirm")}
        keepLabel={t("floor.arrange.discardKeep")}
        onConfirm={leave}
        onClose={() => setConfirmDiscard(false)}
      />
    </Card>
  );
}

/** A piece drawn small beside its name in the menu, keeping its proportions. */
function previewSize(config: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(36 / config.width, 24 / config.height);
  return { width: Math.max(4, Math.round(config.width * scale)), height: Math.max(4, Math.round(config.height * scale)) };
}
