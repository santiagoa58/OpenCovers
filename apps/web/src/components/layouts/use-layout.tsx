import { useId, useState } from "react";
import { InlineAlert } from "@/components/inline-alert";
import { StickyFooter } from "@/components/form-parts";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import { api, type LayoutChanges, type Layouts, type LayoutWhen, type Table } from "@/lib/api";
import { nextQuarter, nowTime, shiftIso, todayIso } from "@/lib/date";
import { layoutName, onNowText, plannedText, shortDate } from "@/lib/layout-words";
import { LayoutPreview } from "./layout-preview";

/** What to put on: a layout, the normal plan (null), or changes made just for that time. */
export interface LayoutPick {
  layoutId: string | null;
  changes?: LayoutChanges;
  extraTables?: Table[];
}

type Length = "today" | "until" | "open" | "allDay" | "hours";

/** What a change of the layout in use says once it is done: what is on now, or what is planned, and what comes after it. */
export function saidAfter(view: Layouts, date: string | null, pick: LayoutPick, t: ReturnType<typeof useT>): string {
  const { layoutId, changed, reason } = view.on;
  // A plan for all of today has begun already.
  const begun = date === todayIso() && reason === "choice" && layoutId === pick.layoutId && changed === Boolean(pick.changes);
  if (date && !begun) return t("layouts.said.planned", { name: layoutName(view, pick.layoutId, Boolean(pick.changes)), date: shortDate(date) });
  const now = Date.now();
  const next = view.choices.find((choice) => Date.parse(choice.startsAt) > now);
  const said = onNowText(view);
  return next ? `${said} ${t("layouts.said.next", { name: layoutName(view, next.layoutId, Boolean(next.changes)), date: plannedText(next) })}` : said;
}

/**
 * The last step before a layout is on: for how long, and who would need another table. `date` is a day that is being
 * planned; without it the layout goes on now.
 */
export function UseLayout({
  venueId,
  view,
  pick,
  date,
  onBack,
  onDone,
}: {
  venueId: string;
  view: Layouts;
  pick: LayoutPick;
  date: string | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const lengthId = useId();
  const [length, setLength] = useState<Length>(date ? "allDay" : "today");
  const [until, setUntil] = useState(() => (nowTime() >= "23:45" ? "00:00" : nextQuarter(nowTime())));
  const [hours, setHours] = useState({ start: "18:00", end: "23:00" });
  const [failure, setFailure] = useState<string | null>(null);

  const name = layoutName(view, pick.layoutId, false);
  const label = pick.changes ? t("layouts.use.changes") : t("layouts.use.title", { name });
  const titleOn = (day: string) => (pick.changes ? t("layouts.use.changesDate", { date: day }) : t("layouts.use.titleDate", { name, date: day }));
  const when: LayoutWhen = date
    ? { date, ...(length === "hours" ? hours : {}) }
    : { now: true, until: length === "today" ? "today" : length === "until" ? until : null };
  // Midnight is the end of today to anyone who picks it.
  const tomorrow = until !== "00:00" && until <= nowTime();
  const sameHours = length === "hours" && hours.start === hours.end;
  const body = { ...pick, when, expectedVersion: view.version };
  const lengths: { value: Length; label: string }[] = date
    ? [{ value: "allDay", label: t("layouts.use.allDay") }, { value: "hours", label: t("layouts.use.hours") }]
    : [
        { value: "today", label: t("layouts.use.today") },
        { value: "until", label: t("layouts.use.until") },
        { value: "open", label: t("layouts.use.open") },
      ];

  async function confirm() {
    setFailure(null);
    const result = await actions.choose(body, (after) => saidAfter(after, date, pick, t));
    if ("failure" in result) setFailure(result.failure);
    else onDone();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{date ? titleOn(shortDate(date)) : label}</DialogTitle>
        <DialogDescription id={lengthId}>{t("layouts.use.how")}</DialogDescription>
      </DialogHeader>
      <SegmentedControl fill labelledBy={lengthId} value={length} onChange={setLength} options={lengths} className="[&>button]:px-2" />
      {length === "until" && (
        <div className="space-y-1">
          <TimeField label={t("layouts.use.untilTime")} value={until} onChange={setUntil} step={15} />
          {tomorrow && <p className="text-sm text-muted-foreground">{t("layouts.use.tomorrow", { date: shortDate(shiftIso(todayIso(), 1)) })}</p>}
        </div>
      )}
      {length === "hours" && (
        <div className="grid grid-cols-2 gap-3">
          <TimeField label={t("layouts.use.from")} value={hours.start} onChange={(start) => setHours({ ...hours, start })} step={15} />
          <TimeField label={t("layouts.use.to")} value={hours.end} onChange={(end) => setHours({ ...hours, end })} step={15} />
        </div>
      )}

      {sameHours ? (
        <InlineAlert>{t("layouts.use.sameHours")}</InlineAlert>
      ) : (
        <LayoutPreview venueId={venueId} view={view} body={body} ask={() => api.chooseLayout(venueId, { ...body, dryRun: true })} />
      )}

      {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
      <StickyFooter>
        <Button type="button" variant="outline" disabled={actions.pending} onClick={onBack}>
          {t("layouts.use.back")}
        </Button>
        <Button type="button" disabled={actions.pending || sameHours} onClick={() => void confirm()}>
          {actions.pending ? t("common.saving") : label}
        </Button>
      </StickyFooter>
    </>
  );
}
