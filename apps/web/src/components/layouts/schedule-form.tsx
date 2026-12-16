import { type FormEvent, useId, useState } from "react";
import { FieldMessage, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { Chip } from "@/components/setup/online-booking-chip";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import { api, type FloorLayout, type Layouts, type LayoutSchedule } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { layoutName, scheduleText } from "@/lib/layout-words";
import { schedulesMeet } from "@/lib/layouts";
import { ALL_WEEKDAYS, WEEKDAYS } from "@/lib/weekdays";
import { LayoutPreview } from "./layout-preview";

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
  const actions = useLayoutActions(venueId);
  const [form, setForm] = useState<LayoutSchedule>(
    () => schedule ?? { id: crypto.randomUUID(), layoutId: layout.id, from: null, until: null, days: ALL_WEEKDAYS, start: null, end: null },
  );
  const [seen, setSeen] = useState(view);
  const [failure, setFailure] = useState<string | null>(null);
  const set = (next: Partial<LayoutSchedule>) => {
    setForm({ ...form, ...next });
    setFailure(null);
  };

  // One date has one day of the week, so the days picked before say nothing about it.
  const oneDate = form.from !== null && form.from === form.until;
  const made = oneDate ? { ...form, days: ALL_WEEKDAYS } : form;
  const part = (current: Layouts) => current.schedules.find((other) => other.id === form.id);
  // A new one goes first, so what was just asked for is what happens.
  const withMade = (current: Layouts) =>
    part(current) ? current.schedules.map((other) => (other.id === form.id ? made : other)) : [made, ...current.schedules];
  const keep = (schedules: (current: Layouts) => LayoutSchedule[]) => ({
    seen,
    view,
    part,
    make: (current: Layouts) => ({ layouts: current.layouts, extraTables: current.extraTables, schedules: schedules(current) }),
  });
  const schedules = withMade(view);
  const place = schedules.indexOf(made);
  const met = (others: LayoutSchedule[]) =>
    others
      .filter((other) => other.layoutId !== layout.id && schedulesMeet(made, other))
      .map((other) => t("layouts.schedule.entry", { name: layoutName(view, other.layoutId), when: scheduleText(other) }))
      .join(", ");
  const stronger = met(schedules.slice(0, place));
  const weaker = met(schedules.slice(place + 1));

  const noDays = !oneDate && form.days.length === 0;
  const badDates = form.from !== null && form.until !== null && form.from > form.until;
  const sameHours = form.start !== null && form.start === form.end;
  const gone = !view.layouts.some((other) => other.id === layout.id);
  const problem = noDays || badDates || sameHours || gone;
  const body = { expectedVersion: view.version, layouts: view.layouts, extraTables: view.extraTables, schedules };

  function finish(result: Awaited<ReturnType<typeof actions.saveEdit>>) {
    if (!("failure" in result)) return onClose();
    setFailure(result.failure);
    if (result.theirs) setSeen(result.theirs);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (problem) return;
    finish(await actions.saveEdit(keep(withMade), () => t("layouts.schedule.saved", { name: layout.name, when: scheduleText(made) })));
  }

  async function remove() {
    const others = (current: Layouts) => current.schedules.filter((other) => other.id !== form.id);
    finish(await actions.saveEdit(keep(others), () => t("layouts.schedule.removed", { name: layout.name })));
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("layouts.schedule.title", { name: layout.name })}</DialogTitle>
          <DialogDescription>{t("layouts.schedule.description")}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => void submit(event)} className="space-y-5">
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

          {/* One date has one day of the week, so there is nothing to choose. */}
          {!oneDate && (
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
          )}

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

          {!problem && (
            <>
              {(stronger || weaker) && (
                <InlineAlert tone="info">
                  {stronger && <p>{t("layouts.schedule.after", { name: layout.name, names: stronger })}</p>}
                  {weaker && <p>{t("layouts.schedule.before", { name: layout.name, names: weaker })}</p>}
                </InlineAlert>
              )}
              <LayoutPreview venueId={venueId} view={view} body={body} ask={() => api.saveLayouts(venueId, { ...body, dryRun: true })} />
            </>
          )}
          {gone && <InlineAlert>{t("layouts.schedule.gone", { name: layout.name })}</InlineAlert>}
          {failure && !gone && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
          <StickyFooter>
            {schedule && !gone && (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={actions.pending} onClick={() => void remove()}>
                {t("layouts.schedule.remove")}
              </Button>
            )}
            <Button type="button" variant="outline" disabled={actions.pending} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={actions.pending || problem}>
              {actions.pending ? t("common.saving") : t("setup.form.saveChanges")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
