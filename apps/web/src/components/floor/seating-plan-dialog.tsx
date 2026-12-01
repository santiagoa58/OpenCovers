import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { api, type Reservation, type SeatingPlanChange, type Table } from "@/lib/api";
import { shiftIso } from "@/lib/date";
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
        className="sm:max-w-6xl max-h-[calc(100dvh-1rem)] p-4 sm:p-6"
        showCloseButton={false}
        onEscapeKeyDown={event => event.preventDefault()}
        onInteractOutside={event => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("floor.draft.title", { date })}</DialogTitle>
          <DialogDescription>{t("floor.draft.intro")}</DialogDescription>
        </DialogHeader>
        {!reservations.data || !tables.data ? (
          <>
            <p role="status">{reservations.isError || tables.isError ? t("floor.draft.loadFailed") : t("floor.draft.loading")}</p>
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

  const save = useMutation({
    mutationFn: (input: { changes: SeatingPlanChange[]; key: string }) => api.applySeatingPlan(venueId, input.changes, input.key),
    onSuccess: () => {
      toast.success(t("floor.draft.saved"));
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
    if (dirty && !window.confirm(t("floor.draft.reloadConfirm"))) return;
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
    save.mutate({ changes, key: request.current.key });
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

  return (
    <>
      <div className="space-y-4 min-w-0">
        <div className="rounded-lg border bg-card p-3 space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2" role="status">
            <strong>{t("floor.draft.changed", { count: changes.length })}</strong>
            <span className={issues.length || stale ? "font-medium text-destructive" : "text-muted-foreground"}>
              {stale ? t("floor.draft.stale") : issues.length ? t("floor.draft.issues") : t("floor.draft.ready")}
            </span>
          </div>
          {(stale || loadError || save.isError) && (
            <div className="flex flex-wrap items-center gap-2" role="alert">
              {loadError ? t("floor.draft.loadFailed") : save.isError ? errorMessage(save.error, t("floor.draft.failed")) : t("floor.draft.stale")}
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void reloadDraft()}>{t("floor.draft.reload")}</Button>
            </div>
          )}
          <p className="text-muted-foreground">{t("floor.draft.live")}</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="min-w-0 space-y-3" aria-labelledby="draft-reservations">
            <h3 id="draft-reservations" className="font-semibold">{t("floor.draft.reservations")}</h3>
            <div className="flex flex-wrap gap-3 items-center text-sm">
              <input className={fieldClass} type="search" aria-label={t("floor.draft.search")} placeholder={t("floor.draft.search")}
                value={search} onChange={event => setSearch(event.target.value)} />
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={adjacent} onChange={event => setAdjacent(event.target.checked)} />
                {t("floor.draft.adjacent")}
              </label>
            </div>
            {!shown.length && <p className="text-sm text-muted-foreground">{normalizedSearch ? t("floor.draft.noMatches") : t("floor.draft.empty")}</p>}
            {shown.map(row => {
              const guest = name(row.id);
              const rowIssues = issues.filter(issue => issue.id === row.id);
              const assigned = row.tables ?? [];
              return (
                <article key={row.id} className={`rounded-lg border p-3 space-y-2 ${rowIssues.length ? "border-destructive/60" : selected === row.id ? "border-primary" : ""}`}>
                  <div className="flex flex-wrap justify-between items-start gap-2">
                    <button type="button" disabled={busy} aria-pressed={selected === row.id}
                      aria-label={t("floor.draft.select", { name: guest })} draggable={!busy}
                      onClick={() => setSelected(current => current === row.id ? null : row.id)}
                      onDragStart={event => { event.dataTransfer.setData("text/plain", row.id); event.dataTransfer.effectAllowed = "move"; setDragging(true); }}
                      onDragEnd={() => setDragging(false)}
                      title={t("floor.draft.drag", { name: guest })}
                      className="text-left font-semibold rounded-md px-1 py-1 cursor-grab hover:bg-accent aria-pressed:bg-accent">
                      {guest}
                    </button>
                    <span className="text-xs text-muted-foreground py-1">
                      {row.date === date ? displayTime(row.time) : t("floor.draft.adjacentDate", { date: row.date, time: displayTime(row.time) })}
                      {draft[row.id] && <span className="ml-2 font-medium">{t("floor.draft.edit")}</span>}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 items-end">
                    <label className="grid gap-1 text-xs">
                      {t("floor.draft.guests", { name: guest })}
                      <input type="number" min={1} step={1} disabled={busy} className={fieldClass + " w-24"}
                        value={row.partySize || ""} onChange={event => patch(row.id, { partySize: Number(event.target.value) })} />
                    </label>
                    <label className="grid gap-1 text-xs">
                      {t("floor.draft.move", { name: guest })}
                      <select className={fieldClass} disabled={busy} value="" onChange={event => patch(row.id, { tables: [event.target.value] })}>
                        <option value="" disabled>{t("floor.draft.choose")}</option>
                        {tableOptions()}
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs">
                      {t("floor.draft.add", { name: guest })}
                      <select className={fieldClass} disabled={busy} value="" onChange={event => patch(row.id, { tables: [...assigned, event.target.value] })}>
                        <option value="" disabled>{t("floor.draft.choose")}</option>
                        {tableOptions(assigned)}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {assigned.map(id => (
                      <Button type="button" key={id} variant="outline" size="sm" disabled={busy}
                        aria-label={t("floor.draft.remove", { table: tableName(id), name: guest })}
                        onClick={() => patch(row.id, { tables: assigned.filter(table => table !== id) })}>{tableName(id)} ×</Button>
                    ))}
                    {assigned.length > 1 && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => patch(row.id, { tables: [] })}>{t("floor.draft.unassign")}</Button>}
                    {draft[row.id] && <Button type="button" variant="ghost" size="sm" disabled={busy}
                      onClick={() => resetRow(row.id)}>{t("floor.draft.reset", { name: guest })}</Button>}
                  </div>
                  {!!rowIssues.length && <ul className="text-sm text-destructive space-y-1">
                    {rowIssues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}
                  </ul>}
                </article>
              );
            })}
          </section>
          <section className="min-w-0 space-y-3" aria-labelledby="draft-tables">
            <h3 id="draft-tables" className="font-semibold">{t("floor.draft.tables")}</h3>
            <p role="status" className="text-sm text-muted-foreground">{selected && rowById.has(selected) ? t("floor.draft.selected", { name: name(selected) }) : t("floor.draft.chooseParty")}</p>
            <div className="grid grid-cols-2 gap-2">
              {sortedTables.map(table => {
                const occupants = visible.filter(row => row.tables?.includes(table.id));
                const conflict = issues.some(issue => issue.type === "overlap" && issue.tableId === table.id);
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
                    className={`rounded-lg border p-2 text-left min-w-0 min-h-16 disabled:cursor-default enabled:hover:bg-accent ${conflict ? "border-destructive/60" : ""}`}>
                    <span className="block text-sm font-semibold">{t("floor.draft.table", { name: table.name, seats: table.seats })}</span>
                    {conflict && <span className="block text-xs text-destructive">{t("floor.draft.conflictTable")}</span>}
                    {occupants.length ? occupants.map(row => (
                      <span key={row.id} className="block break-words text-xs text-muted-foreground">{name(row.id)} · {row.date === date ? displayTime(row.time) : t("floor.draft.adjacentDate", { date: row.date, time: displayTime(row.time) })}</span>
                    )) : <span className="block text-xs text-muted-foreground">{t("floor.draft.noBookings")}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
      <DialogFooter className="sticky bottom-0 z-10 border-t bg-background py-3">
        <Button variant="outline" disabled={busy} onClick={() => { if (!dirty || window.confirm(t("floor.draft.discardConfirm"))) onClose(); }}>
          {dirty ? t("floor.draft.discard") : t("floor.draft.close")}
        </Button>
        <Button variant="outline" disabled={busy || history.length < 2} onClick={undo}>{t("floor.draft.undo")}</Button>
        <Button disabled={busy || !dirty || !!issues.length || stale || loadError} onClick={apply}>
          {save.isPending ? t("floor.draft.applying") : t("floor.draft.apply")}
        </Button>
      </DialogFooter>
    </>
  );
}
