import { CalendarOffIcon, PlusIcon, XIcon } from "lucide-react";
import { currentLocale, useT } from "@/i18n";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { blockedRanges, formatBlockedDates, mergeRanges, type DateRange } from "@/lib/booking-policy";
import { FieldMessage } from "@/components/form-parts";
import { ANCHOR } from "./form-anchor";

/** "Fri, Dec 25, 2026", in the language of the app. */
function dayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(currentLocale(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(year, month - 1, day),
  );
}

function ClosedRange({ range, disabled, onRemove }: { range: DateRange; disabled: boolean; onRemove: () => void }) {
  const t = useT();
  const label = range.from === range.to ? dayLabel(range.from) : t("setup.policy.blockedRange", { from: dayLabel(range.from), to: dayLabel(range.to) });
  return (
    <li className={cn("inline-flex items-center gap-1 rounded-full border bg-muted/60 pl-3 text-sm", disabled && "py-1 pr-3")}>
      <CalendarOffIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
      <span>{label}</span>
      {!disabled && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("setup.policy.blockedRemove", { dates: label })}
          onClick={onRemove}
          className="rounded-full text-muted-foreground hover:bg-background hover:text-destructive"
        >
          <XIcon aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

function ClosedRanges({ ranges, disabled, onRemove }: { ranges: DateRange[]; disabled: boolean; onRemove: (range: DateRange) => void }) {
  const t = useT();
  if (ranges.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
        <CalendarOffIcon aria-hidden="true" className="size-4" />
        {t("setup.policy.blockedNone")}
      </p>
    );
  }
  return (
    <ul data-testid="closed-dates" className="flex flex-wrap gap-2">
      {ranges.map((range) => (
        <ClosedRange key={`${range.from}:${range.to}`} range={range} disabled={disabled} onRemove={() => onRemove(range)} />
      ))}
    </ul>
  );
}

/** Two date pickers and a button: one day when only the first is filled, a run of days when both are. */
function ClosedDateAdder({ backwards, from, to, onFrom, onTo, onAdd }: {
  backwards: boolean;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
  onAdd: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="max-w-full min-w-0 space-y-1.5">
        <Label htmlFor="blocked-from">{t("setup.policy.blockedFrom")}</Label>
        <Input id="blocked-from" name="blockedFrom" type="date" className="w-44 max-w-full" value={from} onChange={(e) => onFrom(e.target.value)} />
      </div>
      <div className="max-w-full min-w-0 space-y-1.5">
        <Label htmlFor="blocked-to">{t("setup.policy.blockedTo")}</Label>
        <Input
          id="blocked-to"
          name="blockedTo"
          type="date"
          className="w-44 max-w-full"
          min={from || undefined}
          aria-invalid={backwards || undefined}
          value={to}
          onChange={(e) => onTo(e.target.value)}
        />
      </div>
      <Button type="button" variant="outline" onClick={onAdd} disabled={!from || backwards}>
        <PlusIcon />
        {t("setup.policy.blockedAdd")}
      </Button>
    </div>
  );
}

/**
 * The days guests cannot book: a list to read, a remove button on each, and two date pickers to add a day or a run
 * of days. Nothing to type in a special format.
 */
export function ClosedDates({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
}) {
  const t = useT();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const ranges = blockedRanges(value);
  const write = (next: DateRange[]) => onChange(formatBlockedDates(mergeRanges(next)));
  const backwards = from !== "" && to !== "" && to < from;

  function add() {
    if (!from || backwards) return;
    write([...ranges, { from, to: to || from }]);
    setFrom("");
    setTo("");
  }

  return (
    <fieldset id="settings-closed" className={cn("min-w-0 space-y-3", ANCHOR)} aria-labelledby="blocked-dates-title" aria-describedby="blocked-dates-help">
      {/* Drawn as the title of a group, like the one under it. A legend only names its fieldset as the first child, so the heading does it. */}
      <div>
        <h3 id="blocked-dates-title" className="font-display text-lg">{t("setup.policy.blockedDates")}</h3>
        <p id="blocked-dates-help" className="text-sm text-muted-foreground">{t("setup.policy.blockedHelp")}</p>
      </div>
      <ClosedRanges ranges={ranges} disabled={disabled} onRemove={(range) => write(ranges.filter((other) => other !== range))} />
      {!disabled && <ClosedDateAdder backwards={backwards} from={from} to={to} onFrom={setFrom} onTo={setTo} onAdd={add} />}
      {backwards && <FieldMessage>{t("setup.policy.blockedBackwards")}</FieldMessage>}
      {error && <FieldMessage id="blockedDates-error">{error}</FieldMessage>}
    </fieldset>
  );
}
