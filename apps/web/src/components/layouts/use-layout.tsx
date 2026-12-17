import { useId, useState } from "react";
import { InlineAlert } from "@/components/inline-alert";
import { StickyFooter } from "@/components/form-parts";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import { api, type LayoutChoice, type Layouts } from "@/lib/api";
import { nextQuarter, nowTime, shiftIso, todayIso } from "@/lib/date";
import { layoutName, shortDate } from "@/lib/layout-words";
import { LayoutPreview } from "./layout-preview";
import { layoutWhen, saidAfter, startLength, type Length, type LayoutPick } from "./layout-pick";

type Hours = { start: string; end: string };

/** The time the layout goes off, or the hours of a day it is on for. */
function LengthFields({
  length,
  until,
  onUntil,
  hours,
  onHours,
}: {
  length: Length;
  until: string;
  onUntil: (until: string) => void;
  hours: Hours;
  onHours: (hours: Hours) => void;
}) {
  const t = useT();
  if (length === "until") {
    // Midnight is the end of today to anyone who picks it.
    const tomorrow = until !== "00:00" && until <= nowTime();
    return (
      <div className="space-y-1">
        <TimeField label={t("layouts.use.untilTime")} value={until} onChange={onUntil} step={15} />
        {tomorrow && <p className="text-sm text-muted-foreground">{t("layouts.use.tomorrow", { date: shortDate(shiftIso(todayIso(), 1)) })}</p>}
      </div>
    );
  }
  if (length !== "hours") return null;
  return (
    <div className="grid grid-cols-2 gap-3">
      <TimeField label={t("layouts.use.from")} value={hours.start} onChange={(start) => onHours({ ...hours, start })} step={15} />
      <TimeField label={t("layouts.use.to")} value={hours.end} onChange={(end) => onHours({ ...hours, end })} step={15} />
    </div>
  );
}

/**
 * The last step before a layout is on: for how long, and who would need another table. `date` is a day that is being
 * planned; without it the layout goes on now.
 */
export function UseLayout({
  venueId,
  view,
  pick,
  edited,
  date,
  onBack,
  onDone,
}: {
  venueId: string;
  view: Layouts;
  pick: LayoutPick;
  /** The choice that is on already, when the pick is its changes edited again. */
  edited: LayoutChoice | null;
  date: string | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const lengthId = useId();
  const [start] = useState(() => startLength(date, edited));
  const [length, setLength] = useState<Length>(start.length);
  const [until, setUntil] = useState(() => start.until ?? (nowTime() >= "23:45" ? "00:00" : nextQuarter(nowTime())));
  const [hours, setHours] = useState(start.hours ?? { start: "18:00", end: "23:00" });
  const [failure, setFailure] = useState<string | null>(null);

  const name = layoutName(view, pick.layoutId, false);
  const label = pick.changes ? t("layouts.use.changes") : t("layouts.use.title", { name });
  const titleOn = (day: string) => (pick.changes ? t("layouts.use.changesDate", { date: day }) : t("layouts.use.titleDate", { name, date: day }));
  const when = layoutWhen(date, length, until, hours);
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
      <LengthFields length={length} until={until} onUntil={setUntil} hours={hours} onHours={setHours} />

      {sameHours ? (
        <InlineAlert>{t("layouts.use.sameHours")}</InlineAlert>
      ) : (
        <LayoutPreview venueId={venueId} view={view} body={body} ask={() => api.chooseLayout(venueId, { ...body, dryRun: true })} edited={edited?.id} />
      )}

      {failure && <InlineAlert reveal={failure}>{failure}</InlineAlert>}
      <StickyFooter>
        <Button type="button" variant="outline" disabled={actions.pending} onClick={onBack}>
          {t("layouts.use.back")}
        </Button>
        <Button type="button" pending={actions.pending} pendingLabel={t("common.saving")} disabled={sameHours} onClick={() => void confirm()}>
          {label}
        </Button>
      </StickyFooter>
    </>
  );
}
