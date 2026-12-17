import { useId, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FieldMessage, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { Chip } from "@/components/setup/online-booking-chip";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";
import { api, type FloorLayout, type Layouts, type LayoutSchedule } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { WEEKDAYS } from "@/lib/weekdays";
import { LayoutPreview } from "./layout-preview";
import { useScheduleForm, type ScheduleFormState } from "./use-schedule-form";

type FieldProps = { ids: string; schedule: ScheduleFormState };

/** From which date to which date the layout is on, or always. */
function DatesField({ ids, schedule }: FieldProps) {
  const t = useT();
  const { form, set, badDates } = schedule;
  return (
    <div className="space-y-2">
      <p id={`${ids}-dates`} className="text-sm font-medium">
        {t("layouts.schedule.dates")}
      </p>
      <SegmentedControl
        fill
        labelledBy={`${ids}-dates`}
        value={form.from === null && form.until === null ? "always" : "between"}
        onChange={(value) => set(value === "always" ? { from: null, until: null } : { from: todayIso(), until: todayIso() })}
        options={[
          { value: "always", label: t("layouts.schedule.always") },
          { value: "between", label: t("layouts.schedule.between") },
        ]}
      />
      {(form.from !== null || form.until !== null) && (
        <div className="grid grid-cols-2 gap-3 max-2xs:grid-cols-1">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{t("layouts.schedule.first")}</p>
            <DateField label={t("layouts.schedule.first")} value={form.from ?? ""} onChange={(from) => from && set({ from, ...(form.until === form.from ? { until: from } : {}) })} />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{t("layouts.schedule.last")}</p>
            <DateField label={t("layouts.schedule.last")} value={form.until ?? ""} onChange={(until) => until && set({ until })} />
          </div>
        </div>
      )}
      {badDates && <FieldMessage>{t("layouts.schedule.badDates")}</FieldMessage>}
    </div>
  );
}

/** The days of the week the layout is on. One date has one day of the week, so there is nothing to choose then. */
function DaysField({ schedule }: { schedule: ScheduleFormState }) {
  const t = useT();
  const { form, set, noDays, oneDate } = schedule;
  if (oneDate) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("layouts.schedule.days")}</legend>
      <div className="flex flex-wrap gap-2">
        {WEEKDAYS.map((day) => (
          <Chip
            key={day.value}
            checked={form.days.includes(day.value)}
            onChange={(on) => set({ days: on ? [...form.days, day.value].sort() : form.days.filter((other) => other !== day.value) })}
          >
            {day.short}
          </Chip>
        ))}
      </div>
      {noDays && <FieldMessage>{t("layouts.schedule.noDays")}</FieldMessage>}
    </fieldset>
  );
}

/** All day, or from one time to another. */
function HoursField({ ids, schedule }: FieldProps) {
  const t = useT();
  const { form, set, sameHours } = schedule;
  return (
    <div className="space-y-2">
      <p id={`${ids}-hours`} className="text-sm font-medium">
        {t("layouts.schedule.hours")}
      </p>
      <SegmentedControl
        fill
        labelledBy={`${ids}-hours`}
        value={form.start === null ? "allDay" : "hours"}
        onChange={(value) => set(value === "allDay" ? { start: null, end: null } : { start: "18:00", end: "23:00" })}
        options={[
          { value: "allDay", label: t("layouts.use.allDay") },
          { value: "hours", label: t("layouts.use.hours") },
        ]}
      />
      {form.start !== null && form.end !== null && (
        <div className="grid grid-cols-2 gap-3">
          <TimeField label={t("layouts.use.from")} value={form.start} onChange={(start) => set({ start })} step={15} />
          <TimeField label={t("layouts.use.to")} value={form.end} onChange={(end) => set({ end })} step={15} />
        </div>
      )}
      {sameHours && <FieldMessage>{t("layouts.use.sameHours")}</FieldMessage>}
    </div>
  );
}

/** What the schedule would do: which other schedules it goes before or after, and the floor it leads to. */
function SchedulePreview({ venueId, view, layout, schedule }: { venueId: string; view: Layouts; layout: FloorLayout; schedule: ScheduleFormState }) {
  const t = useT();
  const { stronger, weaker, body } = schedule;
  return (
    <>
      {(stronger || weaker) && (
        <InlineAlert tone="info">
          {stronger && <p>{t("layouts.schedule.after", { name: layout.name, names: stronger })}</p>}
          {weaker && <p>{t("layouts.schedule.before", { name: layout.name, names: weaker })}</p>}
        </InlineAlert>
      )}
      <LayoutPreview venueId={venueId} view={view} body={body} ask={() => api.saveLayouts(venueId, { ...body, dryRun: true })} />
    </>
  );
}

/** The way to take a schedule away, which asks first: the layout would stop coming on by itself. */
function RemoveSchedule({ name, schedule }: { name: string; schedule: ScheduleFormState }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={schedule.pending} onClick={() => setAsking(true)}>
        {t("layouts.schedule.remove")}
      </Button>
      <ConfirmDialog
        open={asking}
        title={t("layouts.schedule.removeTitle")}
        description={t("layouts.schedule.removeBody", { name })}
        confirmLabel={t("layouts.schedule.remove")}
        keepLabel={t("layouts.schedule.removeKeep")}
        pending={schedule.pending}
        onConfirm={() => void schedule.remove().finally(() => setAsking(false))}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

/** When a layout comes on and goes off by itself: dates, days of the week and hours, in any mix. */
export function ScheduleForm({
  venueId,
  view,
  layout,
  schedule,
  onClose,
}: {
  venueId: string;
  view: Layouts;
  layout: FloorLayout;
  schedule: LayoutSchedule | null;
  onClose: () => void;
}) {
  const t = useT();
  const ids = useId();
  const state = useScheduleForm(venueId, view, layout, schedule, onClose);
  const { pending, problem, gone, failure } = state;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("layouts.schedule.title", { name: layout.name })}</DialogTitle>
          <DialogDescription>{t("layouts.schedule.description")}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => void state.submit(event)} className="space-y-5">
          <DatesField ids={ids} schedule={state} />
          <DaysField schedule={state} />
          <HoursField ids={ids} schedule={state} />
          {!problem && <SchedulePreview venueId={venueId} view={view} layout={layout} schedule={state} />}
          {gone && <InlineAlert>{t("layouts.schedule.gone", { name: layout.name })}</InlineAlert>}
          {failure && !gone && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
          <StickyFooter>
            {schedule && !gone && <RemoveSchedule name={layout.name} schedule={state} />}
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={pending} pendingLabel={t("common.saving")} disabled={problem}>
              {t("setup.form.saveChanges")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
