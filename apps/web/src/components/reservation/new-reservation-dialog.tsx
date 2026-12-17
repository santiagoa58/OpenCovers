import { isApiError } from "@/lib/error-message";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useForm } from "react-hook-form";
import { CalendarSearchIcon, NotebookPenIcon, SparklesIcon } from "lucide-react";
import { cn } from "cn";
import { useNavigation } from "@/components/layout/navigation";
import { NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { TimeField } from "@/components/time-field";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { FieldMessage, FormSection, StickyFooter } from "@/components/form-parts";
import { type Refusal, type RefusalFix, refusalOf } from "@/components/reservation/refusal";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { TablePicker } from "@/components/reservation/table-picker";
import { nearestFree, nextFreeFrom, slotAt, timeOptions } from "@/components/reservation/time-options";
import { useAvailability } from "@/hooks/use-availability";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { longDate } from "@/lib/date";
import { bookingMinutes } from "@/lib/planning-conflicts";
import { type Translate, useT } from "@/i18n";
import { api, COMMENTARY_MAX } from "@/lib/api";
import { unavailableText } from "@/lib/error-message";
import { bestFit, seatsOf, tableChoices, trimTables, unavailableChosen } from "@/lib/table-choices";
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
  /** The same for a table that is joined with others: all of them. */
  initialTableIds?: string[];
  /** Offer the way to every free time of the day. Off on that screen itself. */
  freeTimesLink?: boolean;
}

/** "2 hours", "1 hour 30 minutes" or "45 minutes": how long the table is held, as people say it. */
function holdTime(minutes: number, t: Translate): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("reservation.hold.minutes", { count: rest });
  if (rest === 0) return t("reservation.hold.hours", { count: hours });
  return t("reservation.hold.hoursMinutes", { hours: t("reservation.hold.hours", { count: hours }), minutes: t("reservation.hold.minutes", { count: rest }) });
}

/**
 * A booking, in the order a host takes it on the phone: when and for how many, which table, then who. The engine
 * picks the table unless the host wants a particular one, so the shortest path is a time, a size and "Book table".
 *
 * A booking that is not made says so inside the form, right above its buttons: what stopped it and the way out
 * (`InlineAlert`). It stays until the host changes something, so it cannot be missed the way a passing toast can.
 * The buttons can be out of sight in a long form, so the alert is brought into view each time one arrives.
 */
export function NewReservationDialog({
  venueId,
  date: initialDate,
  time: initialTime,
  partySize: initialPartySize,
  open,
  onOpenChange,
  initialTableId,
  initialTableIds = initialTableId ? [initialTableId] : [],
  freeTimesLink = true,
}: NewReservationDialogProps) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const nav = useNavigation();
  const noHours = useNoOpeningHours(open ? venueId : null);
  const tablesHeading = useId();
  const formRef = useRef<HTMLFormElement>(null);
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
  const [refusal, setRefusal] = useState<Refusal | null>(null);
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
  // What can be chosen then: the floor layout on at that time may close tables or join them.
  const choices = tableChoices(tables, tableAvailability.data?.tables, selected);
  const blocked = choosing ? unavailableChosen(choices, selected) : [];
  const takenSelected =
    choosing && selected.some((id) => Boolean(tableAvailability.data) && statuses.get(id)?.available !== true && !blocked.some((table) => table.id === id));
  const duration = bookingMinutes(config?.turnTimes, validParty ? partySize : 1);
  const tooSmall = choosing && selected.length > 0 && validParty && partySize > seatsOf(choices, selected);
  const noTableFits = validParty && Boolean(tableAvailability.data) && tables.length > 0 && bestFit(choices, partySize, takenIds).length === 0;

  const slot = slotAt(slots, time);
  const closedDay = Boolean(slots) && Object.values(slots ?? {}).every((list) => list.length === 0);
  const offHours = Boolean(slots) && !closedDay && Boolean(time) && !slot;
  const nearest = slot && !slot.available ? nearestFree(slots, time) : undefined;

  // The form starts over each time it opens, from what it was opened with. Only opening does that: the live floor's
  // clock moves on while a host is typing, and a new minute must not wipe the booking they are taking.
  const openedWith = useRef({ initialPartySize, initialTableIds, initialDate, initialTime });
  openedWith.current = { initialPartySize, initialTableIds, initialDate, initialTime };
  useEffect(() => {
    if (!open) return;
    const start = openedWith.current;
    reset({ name: "", contact: "", commentary: "" });
    setSelected(start.initialTableIds);
    setChoosing(start.initialTableIds.length > 0);
    setPartySize(start.initialPartySize);
    setNoteOpen(false);
    setTried(false);
    setRefusal(null);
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
    setRefusal(null);
    setWhen((prev) => ({ ...prev, time: next }));
  }

  const guestsOf = (count: number) => t("common.guests", { count });
  const nameOf = (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(" + ");
  const takenRefusal = (): Refusal => ({
    title: t("reservation.refused.taken"),
    reason: t("reservation.refused.takenReason", { time: holdTime(duration, t) }),
    fixes: ["table", "auto"],
  });

  /** What still stops the booking before anything is sent, so "Book table" never does nothing without a word. */
  function missing(): Refusal | null {
    if (!validParty) return { title: t("reservation.refused.party"), reason: partyError ?? "", fixes: ["party"] };
    if (!choosing) return null;
    if (selected.length === 0) {
      return { title: t("reservation.refused.noTable"), reason: t("reservation.refused.noTableReason", { guests: guestsOf(partySize) }), fixes: ["table", "auto"] };
    }
    if (blocked.length > 0) {
      return {
        title: t("reservation.refused.tableUnavailable"),
        reason: unavailableText(blocked.map((table) => ({ ...table, until: table.until && displayTime(table.until) }))),
        fixes: ["table", "auto"],
      };
    }
    if (tooSmall) {
      return {
        title: t("reservation.refused.tooSmall"),
        reason: t("reservation.picker.short", { tables: nameOf(selected), seats: t("common.seats", { count: seatsOf(choices, selected) }), guests: guestsOf(partySize) }),
        fixes: ["table", "auto"],
      };
    }
    if (tableAvailability.isPending || tableAvailability.isError) {
      return { title: t("reservation.refused.unchecked"), reason: t("reservation.refused.uncheckedReason"), fixes: ["auto"] };
    }
    return takenSelected ? takenRefusal() : null;
  }

  async function onSubmit(values: FormValues) {
    setRefusal(null);
    setTried(true);
    const stopped = missing();
    if (stopped) {
      setRefusal(stopped);
      return;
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
      if (!isConflict) {
        setRefusal(refusalOf(err, t("reservation.refused.notBooked")));
        if (isApiError(err, "table_unavailable")) void tableAvailability.refetch();
        return;
      }
      setRefusal(
        choosing
          ? takenRefusal()
          : {
              title: t("reservation.refused.noneFree", { time: displayTime(time) }),
              reason: t("reservation.auto.noneLeft", { guests: guestsOf(partySize), time: displayTime(time) }),
              fixes: ["time", "pickTables"],
            },
      );
      void tableAvailability.refetch();
    }
  }

  /** Take the person to what fixes the refusal: the field to change gets the focus, so it is in view and in hand. */
  function fix(way: RefusalFix) {
    // The first of these that is on the page: a field that is open comes before the control that would open it.
    const reach = (...selectors: string[]) => {
      const target = selectors.map((selector) => formRef.current?.querySelector<HTMLElement>(selector)).find(Boolean);
      target?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      target?.focus({ preventScroll: true });
    };
    if (way === "auto" || way === "pickTables") {
      setRefusal(null);
      setChoosing(way === "pickTables");
      // After the picker is on the page.
      setTimeout(() => reach("[data-fix=table]"), 0);
      return;
    }
    if (way === "table") reach("[data-fix=table] button[aria-pressed=false]:enabled", "[data-fix=table]");
    if (way === "time") reach("#reservation-time");
    if (way === "date") reach("#reservation-date");
    if (way === "party") reach("[data-fix=party] input", "[data-fix=party] [role=radio][aria-checked=true]", "[data-fix=party] [role=radio]");
  }
  const FIX_LABEL: Partial<Record<RefusalFix, string>> = {
    table: t("reservation.refused.fix.table"),
    auto: t("reservation.auto.auto"),
    pickTables: t("reservation.auto.manual"),
    time: t("reservation.refused.fix.time"),
    date: t("reservation.refused.fix.date"),
    party: t("reservation.refused.fix.party"),
  };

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

        <form ref={formRef} onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <FormSection
            title={t("reservation.section.when")}
            aside={
              // The whole day at a glance, for a host who is looking for a time more than entering one.
              freeTimesLink && nav?.openFreeTimes && !closedDay && (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="-my-2.5 h-auto min-h-11 px-0 has-[>svg]:px-0 sm:-my-1 sm:min-h-8"
                  onClick={() => {
                    onOpenChange(false);
                    nav.openFreeTimes?.({ date, partySize: validParty ? partySize : undefined });
                  }}
                >
                  <CalendarSearchIcon aria-hidden="true" />
                  {t("reservation.new.seeFreeTimes")}
                </Button>
              )
            }
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-xs:grid-cols-1">
              <div className="space-y-1.5">
                <Label htmlFor="reservation-date">{t("floor.date")}</Label>
                <DateField
                  id="reservation-date"
                  label={t("floor.date")}
                  value={date}
                  onChange={(next) => {
                    setRefusal(null);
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
            {/* Nothing opens on this day, or the venue has no opening hours at all: say which, with the way to add them. */}
            {closedDay && <NoOpeningHours venueId={venueId} scope={noHours ? "venue" : "day"} variant="inline" />}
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

            <div className="space-y-1.5" data-fix="party">
              <span className="block text-sm leading-none font-medium">{t("reservation.partySize")}</span>
              <PartySizeField
                id="party-size"
                label={t("reservation.partySize")}
                value={partySize}
                invalid={Boolean(partyError)}
                onChange={(next) => {
                  setRefusal(null);
                  setPartySize(next);
                  // A smaller party lets go of the tables it no longer needs; the first ones chosen stay.
                  setSelected((chosen) => trimTables(choices, chosen, next));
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
                <SegmentedControl
                  size="sm"
                  label={t("reservation.auto.modeLabel")}
                  value={choosing ? "manual" : "auto"}
                  onChange={(mode) => {
                    setRefusal(null);
                    setChoosing(mode === "manual");
                  }}
                  options={[
                    { value: "auto", label: t("reservation.auto.auto") },
                    { value: "manual", label: t("reservation.auto.manual") },
                  ]}
                />
              )
            }
          >
            {tables.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>
            ) : choosing ? (
              <div data-fix="table" tabIndex={-1} className="space-y-3 outline-none">
                {tableAvailability.isError && <FieldMessage>{t("reservation.tableAvailability.failed")}</FieldMessage>}
                <p className="text-xs text-muted-foreground" data-testid="reservation-conflict-summary">
                  {t("reservation.picker.window", { time: holdTime(duration, t) })}
                </p>
                <TablePicker
                  tables={tables}
                  selected={selected}
                  onChange={(next) => {
                    setRefusal(null);
                    setSelected(next);
                  }}
                  partySize={validParty ? partySize : 0}
                  availability={tableAvailability.data?.tables}
                  labelledBy={tablesHeading}
                  lockTaken
                  checking={validParty && tableAvailability.isPending}
                />
                {tried && selected.length === 0 && <FieldMessage>{t("reservation.selectTable")}</FieldMessage>}
                {takenSelected && <FieldMessage>{t("reservation.tableAvailability.conflict", { minutes: duration })}</FieldMessage>}
              </div>
            ) : (
              <div
                data-testid="reservation-auto-table"
                data-fix="table"
                tabIndex={-1}
                className={cn(
                  "flex items-start gap-3 rounded-xl border px-3.5 py-3 text-sm outline-none",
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
                  placeholder={t("reservation.contactPlaceholder")}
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

          {refusal && (
            <InlineAlert
              reveal={refusal}
              title={refusal.title}
              action={
                refusal.fixes.length > 0 &&
                refusal.fixes.map((way, index) => (
                  <Button key={way} type="button" size="sm" variant={index === 0 ? "default" : "outline"} className="min-h-11 sm:min-h-0" onClick={() => fix(way)}>
                    {FIX_LABEL[way]}
                  </Button>
                ))
              }
            >
              {refusal.reason}
            </InlineAlert>
          )}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            {/* Without any opening hours nothing can be booked: the note in "When" says so and how to add them. */}
            <Button type="submit" disabled={isSubmitting || (closedDay && noHours)} className="sm:min-w-36">
              {isSubmitting ? t("reservation.new.creating") : t("reservation.new.create")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
