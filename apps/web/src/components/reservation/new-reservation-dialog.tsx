import { errorMessage, isApiError } from "@/lib/error-message";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useForm } from "react-hook-form";
import { NotebookPenIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldMessage, FormSection, StickyFooter } from "@/components/reservation/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { bestFit, seatsOf, TablePicker, trimTables } from "@/components/reservation/table-picker";
import { nearestFree, nextFreeFrom, slotAt, timeOptions } from "@/components/reservation/time-options";
import { useAvailability } from "@/hooks/use-availability";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { longDate } from "@/lib/date";
import { bookingMinutes } from "@/lib/planning-conflicts";
import { type Translate, useT } from "@/i18n";
import { api, COMMENTARY_MAX } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

interface FormValues {
  name: string;
  contact: string;
  commentary: string;
}

interface NewReservationDialogProps {
  venueId: string;
  date: string;
  time: string;
  partySize: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Preselected when opening from a specific Floor plan table. */
  initialTableId?: string;
}

/** "2 hours", "1 hour 30 minutes" or "45 minutes": how long the table is held, as people say it. */
export function holdTime(minutes: number, t: Translate): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("reservation.hold.minutes", { count: rest });
  if (rest === 0) return t("reservation.hold.hours", { count: hours });
  return t("reservation.hold.hoursMinutes", { hours: t("reservation.hold.hours", { count: hours }), minutes: t("reservation.hold.minutes", { count: rest }) });
}

/**
 * A booking, in the order a host takes it on the phone: when and for how many, which table, then who. The engine
 * picks the table unless the host wants a particular one, so the shortest path is a time, a size and "Book table".
 */
export function NewReservationDialog({
  venueId,
  date: initialDate,
  time: initialTime,
  partySize: initialPartySize,
  open,
  onOpenChange,
  initialTableId,
}: NewReservationDialogProps) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const tablesHeading = useId();
  const { data } = useTables(venueId);
  const { data: config } = useVenueConfig(venueId);
  const tables = data?.tables ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  // The engine picks the tables unless the host asks for particular ones.
  const [choosing, setChoosing] = useState(false);
  // The form starts from the day and time being looked at; both can be changed here without leaving it.
  const [when, setWhen] = useState({ date: initialDate, time: initialTime });
  const { date, time } = when;
  const [partySize, setPartySize] = useState(initialPartySize);
  const [noteOpen, setNoteOpen] = useState(false);
  const [tried, setTried] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The time the form opened with is "now" more often than a slot; it moves to the venue's grid until the host picks one.
  const timeTouched = useRef(false);

  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { isSubmitting },
  } = useForm<FormValues>({ defaultValues: { name: "", contact: "", commentary: "" } });

  const validParty = Number.isFinite(partySize) && partySize >= 1;
  const dayAvailability = useAvailability(open && validParty && date ? venueId : null, date, validParty ? partySize : 1);
  const slots = dayAvailability.data?.availability;
  const tableAvailability = useQuery({
    queryKey: ["table-availability", venueId, date, time, partySize],
    queryFn: () => api.getTableAvailability(venueId, date, time, partySize),
    enabled: open && Boolean(date && time) && validParty,
  });
  const statuses = new Map((tableAvailability.data?.tables ?? []).map((table) => [table.id, table]));
  const takenIds = new Set((tableAvailability.data?.tables ?? []).filter((table) => !table.available).map((table) => table.id));
  const unavailableSelected = choosing && selected.some((id) => Boolean(tableAvailability.data) && statuses.get(id)?.available !== true);
  const duration = bookingMinutes(config?.turnTimes, validParty ? partySize : 1);
  const tooSmall = choosing && selected.length > 0 && validParty && partySize > seatsOf(tables, selected);
  const noTableFits = validParty && Boolean(tableAvailability.data) && tables.length > 0 && bestFit(tables, partySize, takenIds).length === 0;

  const slot = slotAt(slots, time);
  const closedDay = Boolean(slots) && Object.values(slots ?? {}).every((list) => list.length === 0);
  const offHours = Boolean(slots) && !closedDay && Boolean(time) && !slot;
  const nearest = slot && !slot.available ? nearestFree(slots, time) : undefined;

  // The form starts over each time it opens, from what it was opened with. Only opening does that: the live floor's
  // clock moves on while a host is typing, and a new minute must not wipe the booking they are taking.
  const openedWith = useRef({ initialPartySize, initialTableId, initialDate, initialTime });
  openedWith.current = { initialPartySize, initialTableId, initialDate, initialTime };
  useEffect(() => {
    if (!open) return;
    const start = openedWith.current;
    reset({ name: "", contact: "", commentary: "" });
    setSelected(start.initialTableId ? [start.initialTableId] : []);
    setChoosing(Boolean(start.initialTableId));
    setPartySize(start.initialPartySize);
    setNoteOpen(false);
    setTried(false);
    setSubmitError(null);
    setWhen({ date: start.initialDate, time: start.initialTime });
    timeTouched.current = false;
  }, [open, reset]);

  useEffect(() => {
    if (!open || timeTouched.current || !slots || slotAt(slots, time)) return;
    const next = nextFreeFrom(slots, time);
    if (next) setWhen((prev) => ({ ...prev, time: next }));
  }, [open, slots, time]);

  function setTime(next: string) {
    timeTouched.current = true;
    setSubmitError(null);
    setWhen((prev) => ({ ...prev, time: next }));
  }

  async function onSubmit(values: FormValues) {
    setSubmitError(null);
    setTried(true);
    if (!validParty) return;
    if (choosing) {
      if (selected.length === 0 || tooSmall) return;
      if (tableAvailability.isPending || tableAvailability.isError || unavailableSelected) {
        setSubmitError(t("reservation.tableAvailability.conflict", { minutes: duration }));
        return;
      }
    }
    try {
      const created = await api.createReservation(venueId, {
        date,
        time,
        partySize,
        tables: choosing ? selected : undefined,
        guest: {
          name: values.name || undefined,
          contact: values.contact || undefined,
        },
        commentary: values.commentary.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["agenda", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["table-availability", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["floor", venueId] });
      const at = (created?.tables ?? []).map((id) => tables.find((table) => table.id === id)?.name ?? id).join(" + ");
      announceCreated(created, at ? t("reservation.new.doneAt", { tables: at }) : t("reservation.new.done"));
      onOpenChange(false);
    } catch (err) {
      const isConflict = isApiError(err, "slot_taken") || isApiError(err, "no_suitable_table");
      setSubmitError(
        isConflict
          ? choosing
            ? t("reservation.tableAvailability.conflict", { minutes: duration })
            : t("reservation.auto.noneLeft", { guests: t("common.guests", { count: partySize }), time: displayTime(time) })
          : errorMessage(err, t("reservation.new.failed")),
      );
      if (isConflict) void tableAvailability.refetch();
    }
  }

  const guests = validParty ? t("common.guests", { count: partySize }) : "";
  const partyError = !Number.isFinite(partySize) ? t("reservation.partySizeRequired") : partySize < 1 ? t("reservation.atLeastOne") : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-5 sm:max-w-xl"
        // The first field is the date: focusing it on open would pop a phone's date picker before the form is read.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("reservation.new.title")}</DialogTitle>
          <DialogDescription data-testid="reservation-summary">
            <span className="first-letter:uppercase">
              {t("reservation.new.description", { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? longDate(date) : date, time: displayTime(time) })}
            </span>
            {validParty && ` · ${guests}`}
            {` · ${t("reservation.new.held", { time: holdTime(duration, t) })}`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <FormSection title={t("reservation.section.when")}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-xs:grid-cols-1">
              <div className="space-y-1.5">
                <Label htmlFor="reservation-date">{t("floor.date")}</Label>
                <DateField
                  id="reservation-date"
                  label={t("floor.date")}
                  value={date}
                  onChange={(next) => {
                    setSubmitError(null);
                    setWhen((prev) => ({ ...prev, date: next }));
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reservation-time">{t("floor.time")}</Label>
                <TimeField
                  id="reservation-time"
                  label={t("floor.time")}
                  value={time}
                  onChange={setTime}
                  options={slots && !closedDay ? timeOptions(slots, t("reservation.time.full")) : undefined}
                  step={config?.slotIntervalMinutes || 15}
                  className="w-[8.75rem] sm:w-40"
                />
              </div>
            </div>
            {closedDay && <FieldMessage tone="warning">{t("reservation.time.closedDay")}</FieldMessage>}
            {offHours && <FieldMessage tone="warning">{t("reservation.time.offHours", { time: displayTime(time) })}</FieldMessage>}
            {slot && !slot.available && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <FieldMessage tone="warning">{t("reservation.time.fullFor", { time: displayTime(time), guests })}</FieldMessage>
                {nearest && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setTime(nearest)}>
                    {t("reservation.time.useNearest", { time: displayTime(nearest) })}
                  </Button>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-sm leading-none font-medium">{t("reservation.partySize")}</span>
              <PartySizeField
                id="party-size"
                label={t("reservation.partySize")}
                value={partySize}
                invalid={Boolean(partyError)}
                onChange={(next) => {
                  setSubmitError(null);
                  setPartySize(next);
                  // A smaller party lets go of the tables it no longer needs; the first ones chosen stay.
                  setSelected((chosen) => trimTables(tables, chosen, next));
                }}
              />
              {partyError && <FieldMessage>{partyError}</FieldMessage>}
            </div>
          </FormSection>

          <FormSection
            title={t("reservation.section.table")}
            titleId={tablesHeading}
            aside={
              tables.length > 0 && (
                <fieldset aria-label={t("reservation.auto.modeLabel")} className="flex rounded-lg border bg-muted/60 p-0.5">
                  {[false, true].map((manual) => (
                    <button
                      key={String(manual)}
                      type="button"
                      aria-pressed={choosing === manual}
                      onClick={() => {
                        setSubmitError(null);
                        setChoosing(manual);
                      }}
                      className={cn(
                        "min-h-9 rounded-md px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-7",
                        choosing === manual ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {manual ? t("reservation.auto.manual") : t("reservation.auto.auto")}
                    </button>
                  ))}
                </fieldset>
              )
            }
          >
            {tables.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>
            ) : choosing ? (
              <>
                {tableAvailability.isError && <FieldMessage>{t("reservation.tableAvailability.failed")}</FieldMessage>}
                <p className="text-xs text-muted-foreground" data-testid="reservation-conflict-summary">
                  {t("reservation.picker.window", { time: holdTime(duration, t) })}
                </p>
                <TablePicker
                  tables={tables}
                  selected={selected}
                  onChange={(next) => {
                    setSubmitError(null);
                    setSelected(next);
                  }}
                  partySize={validParty ? partySize : 0}
                  availability={tableAvailability.data?.tables}
                  labelledBy={tablesHeading}
                  lockTaken
                  checking={validParty && tableAvailability.isPending}
                />
                {tried && selected.length === 0 && <FieldMessage>{t("reservation.selectTable")}</FieldMessage>}
                {unavailableSelected && <FieldMessage>{t("reservation.tableAvailability.conflict", { minutes: duration })}</FieldMessage>}
              </>
            ) : (
              <div
                data-testid="reservation-auto-table"
                className={cn(
                  "flex items-start gap-3 rounded-xl border px-3.5 py-3 text-sm",
                  noTableFits ? "border-warning/40 bg-warning-soft" : "bg-card",
                )}
              >
                <SparklesIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", noTableFits ? "text-warning" : "text-tint")} />
                <p className="min-w-0">
                  {noTableFits ? (
                    <span className="font-medium">{t("reservation.auto.noneFits", { guests, time: displayTime(time) })}</span>
                  ) : (
                    <>
                      <span className="font-medium">{t("reservation.auto.title")}</span>{" "}
                      <span className="text-muted-foreground">{t("reservation.auto.hint", { guests })}</span>
                    </>
                  )}
                </p>
              </div>
            )}
          </FormSection>

          <FormSection title={t("reservation.section.guest")} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="guest-name">{t("reservation.guestName")}</Label>
                <Input id="guest-name" autoComplete="off" placeholder={t("reservation.guestNamePlaceholder")} {...register("name")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="guest-contact">{t("reservation.contact")}</Label>
                <Input
                  id="guest-contact"
                  autoComplete="off"
                  placeholder="jane@example.com" // i18n-ok
                  {...register("contact")}
                />
              </div>
            </div>
            {noteOpen ? (
              <StaffNoteField id="reservation-commentary" maxLength={COMMENTARY_MAX} inputProps={register("commentary")} />
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2"
                onClick={() => {
                  setNoteOpen(true);
                  // After the field is on the page.
                  setTimeout(() => setFocus("commentary"), 0);
                }}
              >
                <NotebookPenIcon />
                {t("reservation.addNote")}
              </Button>
            )}
          </FormSection>

          {submitError && <FieldMessage>{submitError}</FieldMessage>}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting} className="sm:min-w-36">
              {isSubmitting ? t("reservation.new.creating") : t("reservation.new.create")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
