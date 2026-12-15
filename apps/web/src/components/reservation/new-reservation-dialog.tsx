import { errorMessage, isApiError } from "@/lib/error-message";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { MinusIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StaffNoteField } from "@/components/reservation/staff-note-field";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { longDate } from "@/lib/date";
import { bookingMinutes } from "@/lib/planning-conflicts";
import { useT } from "@/i18n";
import { api, COMMENTARY_MAX } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

interface FormValues {
  partySize: number;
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

export function NewReservationDialog({
  venueId,
  date: initialDate,
  time: initialTime,
  partySize,
  open,
  onOpenChange,
  initialTableId,
}: NewReservationDialogProps) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { data } = useTables(venueId);
  const { data: config } = useVenueConfig(venueId);
  const tables = data?.tables ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  // The form starts from the day and time being looked at; both can be changed here without leaving it.
  const [when, setWhen] = useState({ date: initialDate, time: initialTime });
  const { date, time } = when;
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: { partySize, name: "", contact: "", commentary: "" },
  });

  const watchedPartySize = Number(watch("partySize")) || 0;
  const tableAvailability = useQuery({
    queryKey: ["table-availability", venueId, date, time, watchedPartySize],
    queryFn: () => api.getTableAvailability(venueId, date, time, watchedPartySize),
    enabled: open && Boolean(date && time) && watchedPartySize > 0,
  });
  const statuses = new Map((tableAvailability.data?.tables ?? []).map((table) => [table.id, table]));
  const unavailableSelected = selected.some((id) => Boolean(tableAvailability.data) && statuses.get(id)?.available !== true);
  const reservedCount = (tableAvailability.data?.tables ?? []).filter((table) => !table.available).length;
  const duration = bookingMinutes(config?.turnTimes, watchedPartySize);

  const totalSeats = useMemo(
    () =>
      tables
        .filter((t) => selected.includes(t.id))
        .reduce((sum, t) => sum + t.seats, 0),
    [tables, selected],
  );

  useEffect(() => {
    if (open) {
      reset({ partySize, name: "", contact: "", commentary: "" });
      setSelected(initialTableId ? [initialTableId] : []);
      setSubmitError(null);
      setWhen({ date: initialDate, time: initialTime });
    }
  }, [open, partySize, initialTableId, initialDate, initialTime, reset]);

  function toggleTable(id: string) {
    setSubmitError(null);
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function onSubmit(values: FormValues) {
    setSubmitError(null);
    if (selected.length === 0) {
      toast.error(t("reservation.selectTable"));
      return;
    }
    if (values.partySize > totalSeats) {
      toast.error(t("reservation.partyTooLarge"));
      return;
    }
    if (tableAvailability.isPending || tableAvailability.isError || unavailableSelected) {
      setSubmitError(t("reservation.tableAvailability.conflict", { minutes: duration }));
      return;
    }
    try {
      await api.createReservation(venueId, {
        date,
        time,
        partySize: values.partySize,
        tables: selected,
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
      toast.success(t("reservation.new.done"));
      onOpenChange(false);
    } catch (err) {
      const isConflict = isApiError(err, "slot_taken") || isApiError(err, "no_suitable_table");
      setSubmitError(isConflict
        ? t("reservation.tableAvailability.conflict", { minutes: duration })
        : errorMessage(err, t("reservation.new.failed")));
      if (isConflict) void tableAvailability.refetch();
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
        // The first field is the date: focusing it on open would pop a phone's date picker before the form is read.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("reservation.new.title")}</DialogTitle>
          <DialogDescription>
            <span className="first-letter:uppercase">
              {t("reservation.new.description", { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? longDate(date) : date, time: displayTime(time) })}
            </span>
            <span className="mt-1 block font-medium">{t("reservation.new.duration", { minutes: duration })}</span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto]">
            <div className="space-y-2">
              <Label htmlFor="reservation-date">{t("floor.date")}</Label>
              <Input
                id="reservation-date"
                type="date"
                value={date}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSubmitError(null);
                  setWhen((prev) => ({ ...prev, date: e.target.value }));
                }}
              />
            </div>
            <div className="space-y-2">
              <span className="block text-sm font-medium leading-none">{t("floor.time")}</span>
              <TimeField
                label={t("floor.time")}
                value={time}
                onChange={(next) => {
                  setSubmitError(null);
                  setWhen((prev) => ({ ...prev, time: next }));
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="party-size">{t("reservation.partySize")}</Label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label={t("reservation.partyFewer")}
                disabled={watchedPartySize <= 1}
                onClick={() => setValue("partySize", Math.max(1, watchedPartySize - 1), { shouldValidate: true })}
              >
                <MinusIcon />
              </Button>
              <Input
                id="party-size"
                type="number"
                inputMode="numeric"
                min={1}
                className="text-center tabular-nums"
                {...register("partySize", {
                  valueAsNumber: true,
                  required: t("reservation.partySizeRequired"),
                  min: { value: 1, message: t("reservation.atLeastOne") },
                })}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label={t("reservation.partyMore")}
                onClick={() => setValue("partySize", Math.max(1, watchedPartySize + 1), { shouldValidate: true })}
              >
                <PlusIcon />
              </Button>
            </div>
            {errors.partySize && (
              <p className="text-sm text-destructive">{errors.partySize.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t("reservation.tables")}</Label>
            <p className="text-xs text-muted-foreground">
              {t("reservation.tableAvailability.subtitle")}
            </p>
            {tableAvailability.data && (
              <p className="text-xs font-medium" data-testid="reservation-conflict-summary">
                {t("reservation.tableAvailability.summary", { free: tables.length - reservedCount, booked: reservedCount, minutes: duration })}
              </p>
            )}
            {tableAvailability.isPending && (
              <p className="text-xs text-muted-foreground">{t("reservation.tableAvailability.checking")}</p>
            )}
            {tableAvailability.isError && (
              <p role="alert" className="text-xs text-destructive">{t("reservation.tableAvailability.failed")}</p>
            )}
            {tables.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("reservation.noTables")}
              </p>
            ) : (
              <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
                {tables.map((tbl) => {
                  const status = statuses.get(tbl.id);
                  const booked = status?.available === false;
                  return (
                    <Button
                      key={tbl.id}
                      type="button"
                      variant={selected.includes(tbl.id) ? "default" : "outline"}
                      size="sm"
                      disabled={(booked && !selected.includes(tbl.id)) || tableAvailability.isPending || tableAvailability.isError}
                      aria-label={`${tbl.name} · ${tbl.seats} · ${booked ? t("reservation.tableAvailability.booked") : t("reservation.tableAvailability.free")}`}
                      title={booked && status?.reservedUntil
                        ? t("reservation.tableAvailability.until", { time: displayTime(status.reservedUntil) })
                        : undefined}
                      onClick={() => toggleTable(tbl.id)}
                      className={booked ? "h-auto min-h-11 flex-col items-start gap-0.5 whitespace-normal border-destructive/40 text-left opacity-75" : "h-auto min-h-11 flex-col items-start gap-0.5 whitespace-normal text-left"}
                    >
                      <span className="font-medium">{tbl.name} · {tbl.seats}</span>
                      <span className="text-[11px] leading-tight">
                        {booked && status?.reservedUntil
                          ? t("reservation.tableAvailability.until", { time: displayTime(status.reservedUntil) })
                          : booked
                            ? t("reservation.tableAvailability.booked")
                            : tableAvailability.isPending ? "…" : t("reservation.tableAvailability.free")}
                      </span>
                    </Button>
                  );
                })}
              </div>
            )}
            {unavailableSelected && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {t("reservation.tableAvailability.conflict", { minutes: duration })}
              </p>
            )}
            <p
              className={
                watchedPartySize > totalSeats && selected.length > 0
                  ? "text-sm text-destructive"
                  : "text-sm text-muted-foreground"
              }
            >
              {t("reservation.selected", {
                seats: t("common.seats", { count: totalSeats }),
                guests: t("common.guests", { count: watchedPartySize }),
              })}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="guest-name">{t("reservation.guestName")}</Label>
              <Input id="guest-name" placeholder={t("reservation.guestNamePlaceholder")} {...register("name")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="guest-contact">{t("reservation.contact")}</Label>
              <Input
                id="guest-contact"
                placeholder="jane@example.com" // i18n-ok
                {...register("contact")}
              />
            </div>
          </div>

          <StaffNoteField
            id="reservation-commentary"
            maxLength={COMMENTARY_MAX}
            inputProps={register("commentary")}
          />

          {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? t("reservation.new.creating") : t("reservation.new.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
