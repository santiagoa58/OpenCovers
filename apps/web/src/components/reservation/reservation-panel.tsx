import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArmchairIcon,
  ArrowRightLeftIcon,
  BanIcon,
  CheckCheckIcon,
  ClockIcon,
  HistoryIcon,
  MapPinIcon,
  PencilIcon,
  RotateCcwIcon,
  UserRoundXIcon,
  UsersIcon,
} from "lucide-react";
import { StatusBadge } from "@/components/agenda/status-badge";
import { InlineAlert } from "@/components/inline-alert";
import { ReconfirmationPill } from "@/components/preshift/reconfirmation-pill";
import { CancelReservationDialog } from "@/components/reservation/cancel-reservation-dialog";
import { EditReservationDialog } from "@/components/reservation/edit-reservation-dialog";
import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { ReservationTraceDialog } from "@/components/reservation/reservation-trace-dialog";
import { FormSection, Seats } from "@/components/form-parts";
import { TablePicker } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { longDate } from "@/lib/date";
import { seatsOf, tableChoices, unavailableChosen } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";

const sameTables = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * One reservation and everything staff do to it, in one place: seat it, end the visit, mark a no-show, cancel,
 * choose or change its tables, edit its details and read its history. Opened from an agenda row or a table of the
 * floor plan, so nobody has to leave the screen they are working on.
 */
export function ReservationPanel({
  venueId,
  reservationId,
  onClose,
  onMoveOnFloor,
  readOnly = false,
}: {
  venueId: string;
  reservationId: string | null;
  onClose: () => void;
  /** On the floor plan: pick the new table by tapping it on the plan. */
  onMoveOnFloor?: (reservation: Reservation) => void;
  readOnly?: boolean;
}) {
  const t = useT();
  const { data, isPending, isError } = useQuery({
    queryKey: ["reservation", venueId, reservationId],
    queryFn: () => api.getReservation(venueId, reservationId as string),
    enabled: reservationId !== null,
  });
  const reservation = reservationId !== null && data?.id === reservationId ? data : undefined;

  return (
    <Sheet open={reservationId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent aria-describedby={undefined}>
        {reservation ? (
          <PanelContent
            key={reservation.id}
            venueId={venueId}
            reservation={reservation}
            onClose={onClose}
            onMoveOnFloor={onMoveOnFloor}
            readOnly={readOnly}
          />
        ) : (
          <>
            <SheetHeader>
              <SheetTitle>{t("reservation.panel.title")}</SheetTitle>
            </SheetHeader>
            <SheetBody>
              {isError ? (
                <InlineAlert>{t("floor.card.loadFailed")}</InlineAlert>
              ) : isPending ? (
                <div role="status" aria-label={t("floor.card.loading")} className="space-y-3">
                  <Skeleton className="h-11 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : null}
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function PanelContent({
  venueId,
  reservation: r,
  onClose,
  onMoveOnFloor,
  readOnly,
}: {
  venueId: string;
  reservation: Reservation;
  onClose: () => void;
  onMoveOnFloor?: (reservation: Reservation) => void;
  readOnly: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const actions = useReservationActions(venueId);
  const tablesLabel = useId();
  const { data: tablesData } = useTables(venueId);
  const tables = tablesData?.tables ?? [];
  const saved = r.tables ?? [];
  const [selected, setSelected] = useState<string[]>(saved);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tracing, setTracing] = useState(false);
  // A change the engine refused, shown next to the buttons it came from: the panel stays open, so a passing notice
  // would be gone, or under the sheet, by the time the host looks for the reason.
  const [failure, setFailure] = useState<{ at: "actions" | "tables"; message: string } | null>(null);

  const active = r.status === "booked" || r.status === "seated";
  const savedKey = saved.join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: Follow the saved tables when they change on the server; a list is a new array on every fetch.
  useEffect(() => setSelected(saved), [savedKey]);

  const availability = useQuery({
    queryKey: ["table-availability", venueId, r.date, r.time, r.partySize],
    queryFn: () => api.getTableAvailability(venueId, r.date, r.time, r.partySize),
    enabled: active && !readOnly,
  });

  const dirty = !sameTables(selected, saved);
  const keeps = r.status === "seated" ? saved : [];
  const choices = tableChoices(tables, availability.data?.tables, selected, keeps);
  const tooSmall = selected.length > 0 && r.partySize > seatsOf(choices, selected);
  // A party can always sit at the tables it already has. New ones have to be there at that time.
  const blocked = dirty && unavailableChosen(choices, selected, keeps).length > 0;
  const ready = selected.length > 0 && !tooSmall && !blocked;
  const names = (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(", ");
  const target = { id: r.id, status: r.status, guest: r.guest, tables: saved };

  const failAt = (at: "actions" | "tables") => (message: string) => setFailure({ at, message });

  async function saveTables() {
    if (!dirty || !ready) return;
    setFailure(null);
    await actions.setTables(target, selected, { onError: failAt("tables") });
  }

  async function seat() {
    if (!ready) return;
    setFailure(null);
    if (dirty && !(await actions.setTables(target, selected, { quiet: true, onError: failAt("actions") }))) return;
    if (await actions.setStatus({ ...target, tables: selected }, "seated", { onError: failAt("actions") })) onClose();
  }

  async function change(status: string) {
    setFailure(null);
    if (await actions.setStatus(target, status, { onError: failAt("actions") })) onClose();
  }

  function choose(next: string[]) {
    setFailure(null);
    setSelected(next);
  }

  return (
    <>
      <SheetHeader>
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="min-w-0 break-words">{r.guest.name || t("agenda.rowGuestless")}</SheetTitle>
          <StatusBadge status={r.status} />
        </div>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ClockIcon className="size-4 shrink-0" aria-hidden="true" />
              {/* One run of text, so a long date wraps like a sentence when the text is large. */}
              <span className="min-w-0">
                <span className="inline-block first-letter:uppercase">{longDate(r.date)}</span> · {displayTime(r.time)}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <UsersIcon className="size-4" aria-hidden="true" />
              {t("common.guests", { count: r.partySize })}
            </span>
            {/* Where the party sits, said once here: the table grid below only marks the choice. */}
            {r.tables && r.tables.length > 0 && (
              <span data-testid="panel-tables" className="inline-flex items-center gap-1.5">
                <MapPinIcon className="size-4" aria-hidden="true" />
                <span className="sr-only">{t(r.tables.length === 1 ? "floor.card.table" : "floor.card.tables")}</span>
                {names(r.tables)}
              </span>
            )}
          </div>
        </SheetDescription>
      </SheetHeader>

      <SheetBody>
        {!readOnly && r.status !== "cancelled" && (
          <section aria-label={t("reservation.panel.actions")} className="space-y-2">
            {failure?.at === "actions" && <InlineAlert reveal>{failure.message}</InlineAlert>}
            {r.status === "booked" && (
              <>
                <Button
                  size="lg"
                  className="h-12 w-full text-base"
                  disabled={actions.pending || !ready}
                  onClick={() => void seat()}
                >
                  <ArmchairIcon className="size-5" />
                  {selected.length > 0 && (dirty || saved.length === 0)
                    ? t("reservation.panel.seatAt", { tables: names(selected) })
                    : t("agenda.action.seat")}
                </Button>
                {selected.length === 0 && (
                  <p className="text-sm text-muted-foreground">{t("reservation.panel.chooseTableFirst")}</p>
                )}
                <div className="grid grid-cols-2 gap-2 max-xs:grid-cols-1">
                  <Button variant="outline" disabled={actions.pending} onClick={() => void change("no_show")}>
                    <UserRoundXIcon />
                    {t("common.status.noShow")}
                  </Button>
                  <Button variant="outline" className="text-destructive hover:text-destructive" disabled={actions.pending} onClick={() => setConfirmCancel(true)}>
                    <BanIcon />
                    {t("reservation.cancel.confirm")}
                  </Button>
                </div>
              </>
            )}
            {r.status === "seated" && (
              <>
                <Button size="lg" className="h-12 w-full text-base" disabled={actions.pending} onClick={() => void change("attended")}>
                  <CheckCheckIcon className="size-5" />
                  {t("reservation.action.end")}
                </Button>
                <p className="text-sm text-muted-foreground">{t("reservation.panel.endHint")}</p>
                <div className="grid grid-cols-2 gap-2 max-xs:grid-cols-1">
                  <Button variant="outline" disabled={actions.pending} onClick={() => void change("booked")}>
                    <RotateCcwIcon />
                    {t("agenda.action.undoSeating")}
                  </Button>
                  <Button variant="outline" className="text-destructive hover:text-destructive" disabled={actions.pending} onClick={() => setConfirmCancel(true)}>
                    <BanIcon />
                    {t("reservation.cancel.confirm")}
                  </Button>
                </div>
              </>
            )}
            {r.status === "attended" && (
              <Button variant="outline" className="w-full" disabled={actions.pending} onClick={() => void change("seated")}>
                <RotateCcwIcon />
                {t("reservation.action.reopen")}
              </Button>
            )}
            {r.status === "no_show" && (
              <Button variant="outline" className="w-full" disabled={actions.pending} onClick={() => void change("booked")}>
                <RotateCcwIcon />
                {t("agenda.action.undoNoShow")}
              </Button>
            )}
          </section>
        )}

        <FormSection
          title={t("reservation.tables")}
          titleId={tablesLabel}
          className="first:border-t first:pt-4"
          aside={
            active && !readOnly && onMoveOnFloor && saved.length > 0 ? (
              <Button variant="ghost" size="sm" className="-my-1.5" onClick={() => onMoveOnFloor(r)}>
                <ArrowRightLeftIcon />
                {t("reservation.panel.moveOnFloor")}
              </Button>
            ) : undefined
          }
        >
          {active && !readOnly ? (
            <>
              <TablePicker
                tables={tables}
                selected={selected}
                onChange={choose}
                partySize={r.partySize}
                availability={availability.data?.tables}
                ownTables={saved}
                keeps={keeps}
                labelledBy={tablesLabel}
                disabled={actions.pending}
              />
              {failure?.at === "tables" && <InlineAlert reveal>{failure.message}</InlineAlert>}
              {dirty && (
                <div className="flex flex-wrap gap-2 rounded-xl border border-tint/30 bg-accent/60 p-2">
                  <Button variant="outline" className="flex-1 border-tint/40 bg-card font-semibold" disabled={actions.pending || !ready} onClick={() => void saveTables()}>
                    {actions.pending ? t("common.saving") : t("reservation.assign.save")}
                  </Button>
                  <Button variant="ghost" disabled={actions.pending} onClick={() => choose(saved)}>
                    {t("reservation.panel.resetTables")}
                  </Button>
                </div>
              )}
            </>
          ) : saved.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {saved.map((id) => {
                const table = tables.find((item) => item.id === id);
                return (
                  <li key={id} className="inline-flex items-center gap-2.5 rounded-lg border bg-card px-3 py-1.5 text-sm font-semibold">
                    {table?.name ?? id}
                    {table && <Seats count={table.seats} className="font-normal text-muted-foreground" />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("reservation.panel.noTable")}</p>
          )}
        </FormSection>

        <FormSection title={t("reservation.panel.details")} className="first:border-t first:pt-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t("floor.card.service")}</dt>
            <dd className="first-letter:uppercase">{r.service || "—"}</dd>
            <dt className="text-muted-foreground">{t("floor.card.contact")}</dt>
            <dd className="min-w-0 break-words">{r.guest.contact || "—"}</dd>
            <dt className="text-muted-foreground">{t("floor.card.bookedVia")}</dt>
            <dd className="min-w-0 break-words">{r.bookedVia || "—"}</dd>
            {r.reconfirmation && r.reconfirmation !== "none" && (
              <>
                <dt className="text-muted-foreground">{t("floor.card.reconfirmation")}</dt>
                <dd><ReconfirmationPill value={r.reconfirmation} /></dd>
              </>
            )}
            <ReservationAnnotations commentary={r.commentary} variant="details" />
          </dl>
          <div className="flex flex-wrap gap-2 pt-1">
            {!readOnly && ["booked", "seated", "attended"].includes(r.status) && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <PencilIcon />
                {t("agenda.editDetails")}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setTracing(true)}>
              <HistoryIcon />
              {t("agenda.viewTrace")}
            </Button>
          </div>
        </FormSection>
      </SheetBody>

      <CancelReservationDialog
        reservation={confirmCancel ? r : null}
        pending={actions.pending}
        onConfirm={() =>
          void actions.cancel(target).then((ok) => {
            setConfirmCancel(false);
            if (ok) onClose();
          })
        }
        onClose={() => setConfirmCancel(false)}
      />
      <EditReservationDialog venueId={venueId} reservation={editing ? r : null} onOpenChange={(open) => !open && setEditing(false)} />
      <ReservationTraceDialog venueId={venueId} reservation={tracing ? r : null} onOpenChange={(open) => !open && setTracing(false)} />
    </>
  );
}
