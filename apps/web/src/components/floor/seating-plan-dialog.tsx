import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { cn } from "cn";
import { GripVerticalIcon, MinusIcon, PencilLineIcon, PlusIcon, RotateCcwIcon, TriangleAlertIcon, Undo2Icon, UsersIcon, XIcon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Seats, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import { api, type Reservation, type SeatingPlanChange, type Table } from "@/lib/api";
import { dateTime, longDate, shiftIso } from "@/lib/date";
import { errorMessage, isApiError } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import { draftChanges, draftIssues, editDraft, projectDraft, staleDraft, type Draft, type DraftIssue } from "@/lib/seating-draft";
import { useTables } from "@/hooks/use-tables";

const fieldClass = "min-h-10 min-w-0 rounded-md border bg-background px-2 text-sm";

export function SeatingPlanDialog({ venueId, date, onClose }: { venueId: string; date: string; onClose: () => void }) {
  const t = useT();
  const reservations = useQuery({
    queryKey: ["seating-plan", venueId, date],
    queryFn: () => api.searchReservations(venueId, shiftIso(date, -1), shiftIso(date, 2)),
    staleTime: 0,
  });
  const tables = useTables(venueId);
  async function reload() {
    const results = await Promise.all([reservations.refetch(), tables.refetch()]);
    return results.every(result => result.isSuccess);
  }
  return (
    <Dialog open>
      <DialogContent
        className="p-4 sm:max-w-6xl sm:p-6"
        showCloseButton={false}
        onEscapeKeyDown={event => event.preventDefault()}
        onInteractOutside={event => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("floor.draft.title")}</DialogTitle>
          <DialogDescription>{t("floor.draft.intro", { date: longDate(date) })}</DialogDescription>
        </DialogHeader>
        {!reservations.data || !tables.data ? (
          <>
            {reservations.isError || tables.isError ? <InlineAlert>{t("floor.draft.loadFailed")}</InlineAlert> : <p role="status">{t("floor.draft.loading")}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>{t("floor.draft.close")}</Button>
              {(reservations.isError || tables.isError) && <Button onClick={() => void reload()}>{t("floor.draft.retry")}</Button>}
            </DialogFooter>
          </>
        ) : (
          <SeatingPlanEditor venueId={venueId} date={date} live={reservations.data.reservations} tables={tables.data.tables}
            onClose={onClose} reload={reload} loadError={reservations.isError || tables.isError} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SeatingPlanEditor({ venueId, date, live, tables, onClose, reload, loadError }: {
  venueId: string; date: string; live: Reservation[]; tables: Table[];
  onClose: () => void; reload: () => Promise<boolean>; loadError: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const [history, setHistory] = useState<Draft[]>([{}]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [adjacent, setAdjacent] = useState(false);
  const [search, setSearch] = useState("");
  const [reloading, setReloading] = useState(false);
  // Leaving or reloading with changes not saved is asked first, in the app's own dialog.
  const [asking, setAsking] = useState<"discard" | "reload" | null>(null);
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const draft = history[history.length - 1];
  const changes = draftChanges(draft);
  const dirty = changes.length > 0;
  const projected = projectDraft(live, draft);
  const issues = draftIssues(projected, tables, draft);
  const stale = staleDraft(live, draft);
  const rowById = new Map(projected.map(row => [row.id, row]));
  const tableById = new Map(tables.map(table => [table.id, table]));
  const tableName = (id: string) => tableById.get(id)?.name || id;
  const name = (id: string) => rowById.get(id)?.guest.name || t("agenda.rowGuestless");
  const sortedTables = [...tables].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const affected = new Set(issues.map(issue => issue.id));
  const visible = projected.filter(row => row.date === date || adjacent || affected.has(row.id) || draft[row.id]);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const shown = visible.filter(row => !normalizedSearch ||
    [name(row.id), ...(row.tables ?? []).map(tableName)].some(value => value.toLocaleLowerCase().includes(normalizedSearch)));

  // The plan is undone by the plan that puts every party back: its old tables and size, at the version this save
  // gave it. It runs from the toast after the dialog has closed, so it uses nothing of the component.
  const undoPlan = async (inverse: SeatingPlanChange[]) => {
    try {
      await api.applySeatingPlan(venueId, inverse, crypto.randomUUID());
      toast.success(t("undo.planUndone"));
    } catch {
      toast.error(t("undo.planFailed"));
    } finally {
      void queryClient.invalidateQueries();
    }
  };

  const save = useMutation({
    mutationFn: (input: { changes: SeatingPlanChange[]; key: string; inverse: SeatingPlanChange[] | null }) =>
      api.applySeatingPlan(venueId, input.changes, input.key),
    onSuccess: (_answer, input) => {
      const inverse = input.inverse;
      toast.success(t("floor.draft.saved"), inverse ? { action: { label: t("common.undo"), onClick: () => void undoPlan(inverse) } } : undefined);
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: error => {
      if (isApiError(error, "slot_taken") || isApiError(error, "reservation_changed") || isApiError(error, "party_size_too_large")) {
        void reload();
      }
    },
  });
  const busy = save.isPending || reloading;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function patch(id: string, value: { partySize?: number; tables?: string[] }) {
    if (busy) return;
    const row = rowById.get(id);
    if (!row) return;
    save.reset();
    request.current = null;
    setHistory(previous => {
      const next = editDraft(previous[previous.length - 1], row, value);
      return [...previous, next];
    });
  }

  function undo() {
    save.reset();
    request.current = null;
    setHistory(previous => previous.length > 1 ? previous.slice(0, -1) : previous);
  }

  function resetRow(id: string) {
    save.reset();
    request.current = null;
    setHistory(previous => {
      const next = { ...previous[previous.length - 1] };
      delete next[id];
      return [...previous, next];
    });
  }

  async function reloadDraft() {
    setAsking(null);
    setReloading(true);
    try {
      if (await reload()) {
        setHistory([{}]);
        setSelected(null);
        request.current = null;
        save.reset();
      }
    } finally {
      setReloading(false);
    }
  }

  function apply() {
    if (!dirty || issues.length || stale || busy || loadError) return;
    const fingerprint = JSON.stringify(changes);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
    // A party that had no table before cannot be put back by a plan (a plan always seats), so that save has no Undo.
    // `live` holds the bookings as the server has them; the rows on screen already carry the draft.
    const before = changes.map((change) => live.find((row) => row.id === change.id));
    const inverse = before.every((row) => row && (row.tables?.length ?? 0) > 0)
      ? changes.map((change, index) => ({
          id: change.id,
          expectedVersion: change.expectedVersion + 1,
          partySize: (before[index] as Reservation).partySize,
          tables: (before[index] as Reservation).tables as string[],
        }))
      : null;
    save.mutate({ changes, key: request.current.key, inverse });
  }

  function issueText(issue: DraftIssue) {
    const guest = name(issue.id);
    if (issue.type === "tooSmall") return t("floor.draft.tooSmall", { name: guest, guests: rowById.get(issue.id)?.partySize ?? 0, seats: issue.seats });
    if (issue.type === "overlap") return t("floor.draft.overlap", { name: guest, other: name(issue.otherId), table: tableName(issue.tableId) });
    if (issue.type === "unassigned") return t("floor.draft.unassigned", { name: guest });
    if (issue.type === "missingTable") return t("floor.draft.missingTable", { name: guest });
    if (issue.type === "duration") return t("floor.draft.duration", { name: guest });
    return t("floor.draft.invalidGuests", { name: guest });
  }

  function tableOptions(excluded: string[] = []) {
    return sortedTables.filter(table => !excluded.includes(table.id)).map(table => (
      <option key={table.id} value={table.id}>{t("floor.draft.seatLabel", { name: table.name, seats: table.seats })}</option>
    ));
  }

  const when = (row: { date: string; time: string }) =>
    row.date === date ? displayTime(row.time) : t("floor.draft.adjacentDate", { date: dateTime(row.date, { day: "numeric", month: "short" }), time: displayTime(row.time) });
  // What stops the plan from being applied until the live plan is read again; a party marked in red is not one of these.
  const failure = stale ? t("floor.draft.stale") : loadError ? t("floor.draft.loadFailed") : save.isError ? errorMessage(save.error, t("floor.draft.failed")) : null;

  return (
    <>
      <div className="space-y-4 min-w-0">
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm",
            issues.length ? "border-destructive/50 bg-destructive/5" : dirty && !failure ? "border-tint/40 bg-primary/5" : "bg-muted/40",
          )}
        >
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1" role="status">
            {issues.length > 0 && <TriangleAlertIcon className="size-4 shrink-0 text-destructive" aria-hidden />}
            {!issues.length && !failure && dirty && <PencilLineIcon className="size-4 shrink-0 text-tint" aria-hidden />}
            <strong className="font-semibold">{dirty ? t("floor.draft.changed", { count: changes.length }) : t("floor.draft.changedNone")}</strong>
            {/* A failure says its own piece in the alert below, so this line does not call the plan ready over it. */}
            {(issues.length > 0 || !failure) && (
              <span className={issues.length ? "font-medium text-destructive" : "text-muted-foreground"}>
                {issues.length ? t("floor.draft.issues") : dirty ? t("floor.draft.ready") : t("floor.draft.live")}
              </span>
            )}
          </p>
        </div>
        {failure && (
          <InlineAlert action={<Button variant="outline" size="sm" className="max-sm:min-h-11" disabled={busy} onClick={() => (dirty ? setAsking("reload") : void reloadDraft())}>{t("floor.draft.reload")}</Button>}>
            {failure}
          </InlineAlert>
        )}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className="min-w-0 space-y-3" aria-labelledby="draft-reservations">
            <h3 id="draft-reservations" className="text-sm font-semibold text-muted-foreground">{t("floor.draft.reservations")}</h3>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <input className={cn(fieldClass, "min-w-40 flex-1")} type="search" aria-label={t("floor.draft.search")} placeholder={t("floor.draft.search")}
                value={search} onChange={event => setSearch(event.target.value)} />
              <label className="flex min-h-10 items-center gap-2">
                <input type="checkbox" className="size-4 accent-primary" checked={adjacent} onChange={event => setAdjacent(event.target.checked)} />
                {t("floor.draft.adjacent")}
              </label>
            </div>
            {!shown.length && <p className="text-sm text-muted-foreground">{normalizedSearch ? t("floor.draft.noMatches") : t("floor.draft.empty")}</p>}
            {shown.map(row => {
              const guest = name(row.id);
              const rowIssues = issues.filter(issue => issue.id === row.id);
              const assigned = row.tables ?? [];
              const picked = selected === row.id;
              return (
                <article key={row.id} className={cn(
                  "space-y-2.5 rounded-lg border bg-card p-3 transition-colors",
                  rowIssues.length ? "border-destructive/60" : picked ? "border-tint ring-2 ring-tint/25" : "",
                )}>
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={busy} aria-pressed={picked}
                      aria-label={t("floor.draft.select", { name: guest })} draggable={!busy}
                      onClick={() => setSelected(current => current === row.id ? null : row.id)}
                      onDragStart={event => { event.dataTransfer.setData("text/plain", row.id); event.dataTransfer.effectAllowed = "move"; setDragging(true); }}
                      onDragEnd={() => setDragging(false)}
                      title={t("floor.draft.drag", { name: guest })}
                      className="-ml-1 flex min-h-10 min-w-0 flex-1 cursor-grab items-center gap-2 rounded-md px-1 text-left hover:bg-accent aria-pressed:bg-accent">
                      <GripVerticalIcon className="size-4 shrink-0 text-muted-foreground max-lg:hidden" aria-hidden />
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{when(row)}</span>
                      <span className="min-w-0 truncate font-semibold">{guest}</span>
                    </button>
                    {draft[row.id] && (
                      <>
                        <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-tint">{t("floor.draft.edit")}</span>
                        <Button type="button" variant="ghost" size="icon-sm" disabled={busy} title={t("floor.draft.reset", { name: guest })}
                          aria-label={t("floor.draft.reset", { name: guest })} onClick={() => resetRow(row.id)}>
                          <RotateCcwIcon aria-hidden />
                        </Button>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex items-center gap-1">
                      <UsersIcon className="mr-1 size-4 text-muted-foreground" aria-hidden />
                      <Button type="button" variant="outline" size="icon-sm" disabled={busy || row.partySize <= 1}
                        aria-label={t("floor.draft.fewer", { name: guest })} onClick={() => patch(row.id, { partySize: row.partySize - 1 })}>
                        <MinusIcon aria-hidden />
                      </Button>
                      <input type="number" inputMode="numeric" min={1} step={1} disabled={busy} aria-label={t("floor.draft.guests", { name: guest })}
                        className={cn(fieldClass, "min-h-8 w-12 px-1 text-center font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none")}
                        value={row.partySize || ""} onChange={event => patch(row.id, { partySize: Number(event.target.value) })} />
                      <Button type="button" variant="outline" size="icon-sm" disabled={busy}
                        aria-label={t("floor.draft.more", { name: guest })} onClick={() => patch(row.id, { partySize: (row.partySize || 0) + 1 })}>
                        <PlusIcon aria-hidden />
                      </Button>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 max-sm:basis-full">
                      {!assigned.length && <span className="rounded-md border border-dashed border-destructive/50 px-2 py-1 text-xs font-medium text-destructive">{t("floor.draft.noTable")}</span>}
                      {assigned.map(id => (
                        <button type="button" key={id} disabled={busy}
                          aria-label={t("floor.draft.remove", { table: tableName(id), name: guest })} title={t("floor.draft.remove", { table: tableName(id), name: guest })}
                          onClick={() => patch(row.id, { tables: assigned.filter(table => table !== id) })}
                          className="inline-flex min-h-8 items-center gap-1 rounded-md border bg-muted/60 pr-1 pl-2 text-sm font-medium hover:bg-accent">
                          {tableName(id)}<XIcon className="size-3.5 text-muted-foreground" aria-hidden />
                        </button>
                      ))}
                      <NativeSelect size="sm" className="w-auto max-w-36 font-medium" disabled={busy} value="" aria-label={t("floor.draft.move", { name: guest })}
                        onChange={event => patch(row.id, { tables: [event.target.value] })}>
                        <option value="" disabled>{t("floor.draft.moveShort")}</option>
                        {tableOptions()}
                      </NativeSelect>
                      {!!assigned.length && (
                        <NativeSelect size="sm" className="w-auto max-w-36 font-medium" disabled={busy} value="" aria-label={t("floor.draft.add", { name: guest })}
                          onChange={event => patch(row.id, { tables: [...assigned, event.target.value] })}>
                          <option value="" disabled>{t("floor.draft.addShort")}</option>
                          {tableOptions(assigned)}
                        </NativeSelect>
                      )}
                    </div>
                  </div>
                  {!!rowIssues.length && <ul className="space-y-1 text-sm font-medium text-destructive">
                    {rowIssues.map((issue) => { const text = issueText(issue); return <li key={text}>{text}</li>; })}
                  </ul>}
                </article>
              );
            })}
          </section>
          <section className="min-w-0 space-y-3" aria-labelledby="draft-tables">
            <h3 id="draft-tables" className="text-sm font-semibold text-muted-foreground">{t("floor.draft.tables")}</h3>
            <p role="status" className={cn("text-sm", selected && rowById.has(selected) ? "font-medium text-tint" : "text-muted-foreground")}>
              {selected && rowById.has(selected) ? t("floor.draft.selected", { name: name(selected) }) : t("floor.draft.chooseParty")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {sortedTables.map(table => {
                const occupants = visible.filter(row => row.tables?.includes(table.id));
                const conflict = issues.some(issue => issue.type === "overlap" && issue.tableId === table.id);
                const mine = !!selected && occupants.some(row => row.id === selected);
                return (
                  <button key={table.id} type="button" disabled={busy || (!selected && !dragging)}
                    onClick={() => { if (selected) patch(selected, { tables: [table.id] }); }}
                    onDragOver={event => { if (!busy && dragging) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
                    onDrop={event => {
                      event.preventDefault();
                      const id = event.dataTransfer.getData("text/plain");
                      if (dragging && rowById.has(id)) { setSelected(id); patch(id, { tables: [table.id] }); }
                      setDragging(false);
                    }}
                    className={cn(
                      "min-h-16 min-w-0 rounded-lg border p-2 text-left transition-colors disabled:cursor-default enabled:hover:border-tint enabled:hover:bg-accent",
                      conflict ? "border-destructive/60 bg-destructive/5" : mine ? "border-tint bg-primary/5" : occupants.length ? "bg-card" : "border-dashed bg-transparent",
                    )}>
                    <span className="sr-only">{t("floor.draft.table", { name: table.name, seats: table.seats })}</span>
                    <span className="flex items-center justify-between gap-2" aria-hidden>
                      <span className="truncate text-sm font-semibold">{table.name}</span>
                      <Seats count={table.seats} className="text-xs text-muted-foreground" />
                    </span>
                    {conflict && <span className="block text-xs font-medium text-destructive">{t("floor.draft.conflictTable")}</span>}
                    {occupants.length ? occupants.map(row => (
                      <span key={row.id} className="mt-0.5 block text-xs break-words text-foreground/80"><span className="font-medium tabular-nums">{when(row)}</span> {name(row.id)}</span>
                    )) : <span className="mt-0.5 block text-xs text-muted-foreground">{t("floor.draft.noBookings")}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
      {/* The dialog is narrower inside on a phone than the others, so the footer reaches its edges by that much. */}
      <StickyFooter className="items-center max-sm:-mx-4 max-sm:px-4">
        <Button variant="ghost" disabled={busy} onClick={() => (dirty ? setAsking("discard") : onClose())}>
          {dirty ? t("floor.draft.discard") : t("floor.draft.close")}
        </Button>
        <Button variant="outline" disabled={busy || history.length < 2} onClick={undo}>
          <Undo2Icon aria-hidden /><span className="max-sm:sr-only">{t("floor.draft.undo")}</span>
        </Button>
        <Button disabled={busy || !dirty || !!issues.length || stale || loadError} onClick={apply}>
          {save.isPending ? t("floor.draft.applying") : t("floor.draft.apply")}
        </Button>
      </StickyFooter>
      <ConfirmDialog
        open={asking === "discard"}
        title={t("floor.draft.discardTitle", { count: changes.length })}
        description={t("floor.draft.discardBody")}
        confirmLabel={t("floor.draft.discard")}
        keepLabel={t("floor.draft.keepEditing")}
        onConfirm={onClose}
        onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === "reload"}
        title={t("floor.draft.reloadTitle")}
        description={t("floor.draft.reloadBody")}
        confirmLabel={t("floor.draft.reload")}
        keepLabel={t("floor.draft.keepEditing")}
        onConfirm={() => void reloadDraft()}
        onClose={() => setAsking(null)}
      />
    </>
  );
}
