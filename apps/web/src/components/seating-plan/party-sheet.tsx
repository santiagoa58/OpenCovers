import { useEffect, useId, useState } from "react";
import { ChevronDownIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { cn } from "cn";
import { FormSection } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n";
import { bookingMinutes } from "@/lib/planning-conflicts";
import type { PairKind, PartyPatch, PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { ArrivalField } from "./arrival-field";
import { PartyCompany } from "./party-company";
import { PlanTablePicker } from "./plan-table-picker";
import { StayField } from "./stay-field";
import type { PlanState } from "./use-plan";
import type { PlanWords } from "./words";

/**
 * Everything the plan can change about one party, the table first and the time last: guests were promised a time, not
 * a table. Each change is made at once, as a step Undo takes back, so there is nothing to save here.
 */
export function PartySheet({
  row,
  state,
  words,
  venueId,
  date,
  onPatch,
  onJoin,
  onSeparate,
  onPair,
  onUnpair,
  onReset,
  onClose,
}: {
  row: PlanRow | null;
  state: PlanState;
  words: PlanWords;
  venueId: string;
  date: string;
  onPatch: (patch: PartyPatch) => void;
  onJoin: (other: string) => void;
  onSeparate: () => void;
  onPair: (other: string, kind: PairKind) => void;
  onUnpair: (other: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        {row && <PartyFields key={row.ref} {...{ row, state, words, venueId, date, onPatch, onJoin, onSeparate, onPair, onUnpair, onReset, onClose }} />}
      </SheetContent>
    </Sheet>
  );
}

type FieldsProps = {
  row: PlanRow;
  state: PlanState;
  venueId: string;
  date: string;
  onPatch: (patch: PartyPatch) => void;
};

/** The table of the party, and whether the plan keeps it when it suggests tables. */
function TableSection({ row, state, venueId, date, onPatch }: FieldsProps) {
  const t = useT();
  const id = useId();
  return (
    <FormSection
      title={t("seating.party.table")}
      titleId={`${id}-table`}
      aside={
        row.tables.length > 0 &&
        !row.seated && (
          <Button type="button" variant="ghost" size="sm" className="-my-1 min-h-11 sm:min-h-8" onClick={() => onPatch({ tables: [], pinned: false })}>
            {t("seating.party.clearTable")}
          </Button>
        )
      }
    >
      {/* A table somebody chose by hand is kept: Suggest tables works around it until the switch is turned off. */}
      <PlanTablePicker
        venueId={venueId}
        row={row}
        rows={state.rows}
        nearby={state.nearby}
        date={date}
        tables={state.tables}
        turnTimes={state.turnTimes}
        labelledBy={`${id}-table`}
        onChange={(tables) => onPatch({ tables, pinned: tables.length > 0 })}
      />
      {row.tables.length > 0 && !row.seated && (
        <div className="flex items-center justify-between gap-4 rounded-xl border px-3.5 py-3">
          <div className="min-w-0">
            <Label htmlFor={`${id}-keep`}>{t("seating.party.keep")}</Label>
            <p id={`${id}-keep-hint`} className="mt-1 text-sm text-muted-foreground">
              {t("seating.party.keepHint")}
            </p>
          </div>
          <Switch id={`${id}-keep`} aria-describedby={`${id}-keep-hint`} checked={row.pinned} onCheckedChange={(pinned) => onPatch({ pinned })} />
        </div>
      )}
    </FormSection>
  );
}

/** The time of the party, behind a button: guests were promised it, so it is the last thing to change. */
function TimeSection({ row, venueId, date, onPatch }: Omit<FieldsProps, "state">) {
  const t = useT();
  const id = useId();
  const [timeOpen, setTimeOpen] = useState(row.changed.includes("time"));
  return (
    <Collapsible asChild open={timeOpen} onOpenChange={setTimeOpen}>
      <section className="border-t pt-4">
        <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {t("seating.party.changeTime")}
          <ChevronDownIcon aria-hidden="true" className={cn("size-4 text-muted-foreground transition-transform duration-base", timeOpen && "rotate-180")} />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 space-y-1.5">
          <Label htmlFor={`${id}-time`}>{t("seating.party.time")}</Label>
          <ArrivalField id={`${id}-time`} label={t("seating.party.time")} venueId={venueId} date={date} value={row.time} onChange={(time) => onPatch({ time })} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

/** Undo what the plan changed about the party, or take a new party out again; and close the sheet. */
function SheetActions({ row, onReset, onClose }: { row: PlanRow; onReset: () => void; onClose: () => void }) {
  const t = useT();
  const edited = !row.stored || row.changed.length > 0;
  return (
    <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
      {edited ? (
        <Button
          type="button"
          variant="outline"
          className={row.stored ? undefined : "text-destructive"}
          onClick={() => {
            onReset();
            if (!row.stored) onClose();
          }}
        >
          {row.stored ? <RotateCcwIcon aria-hidden="true" /> : <Trash2Icon aria-hidden="true" />}
          {row.stored ? t("seating.party.reset") : t("seating.party.remove")}
        </Button>
      ) : (
        <span />
      )}
      <Button type="button" onClick={onClose}>
        {t("common.done")}
      </Button>
    </div>
  );
}

function PartyFields({
  row,
  state,
  words,
  venueId,
  date,
  onPatch,
  onJoin,
  onSeparate,
  onPair,
  onUnpair,
  onReset,
  onClose,
}: {
  row: PlanRow;
  state: PlanState;
  words: PlanWords;
  venueId: string;
  date: string;
  onPatch: (patch: PartyPatch) => void;
  onJoin: (other: string) => void;
  onSeparate: () => void;
  onPair: (other: string, kind: PairKind) => void;
  onUnpair: (other: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const id = useId();
  // The number field can be empty for a moment while it is typed in; the plan only ever holds a real number.
  const [guests, setGuests] = useState(row.partySize);
  useEffect(() => setGuests(row.partySize), [row.partySize]);
  const usual = bookingMinutes(state.turnTimes, row.partySize);

  return (
    <>
      <SheetHeader>
        <SheetTitle>{words.name(row.ref)}</SheetTitle>
        <SheetDescription>
          {displayTime(row.time)} · {t("common.guests", { count: row.partySize })}
          {row.seated && ` · ${t("seating.party.seated")}`}
        </SheetDescription>
      </SheetHeader>
      <SheetBody>
        <TableSection {...{ row, state, venueId, date, onPatch }} />

        <FormSection title={t("seating.party.stay")}>
          <StayField value={row.stay} usual={usual} onChange={(stay) => onPatch({ stay })} />
        </FormSection>

        <FormSection title={t("seating.party.guests")}>
          <PartySizeField
            id={`${id}-guests`}
            label={t("seating.party.guests")}
            value={guests}
            onChange={(next) => {
              setGuests(next);
              if (Number.isInteger(next) && next >= 1) onPatch({ partySize: next });
            }}
          />
        </FormSection>

        {/* TODO(seating-plan): "Seat with" sits below Stay and Guests, far down the sheet on a phone, and is
            hidden when nobody has the same time, so people do not find it. Move it up next to the table, and say
            why it is empty. */}
        <PartyCompany
          {...{ row, words, onJoin, onSeparate, onPair, onUnpair }}
          rows={state.rows}
          rules={state.entry.plan.rules}
        />

        {!row.seated && <TimeSection {...{ row, venueId, date, onPatch }} />}
        <SheetActions {...{ row, onReset, onClose }} />
      </SheetBody>
    </>
  );
}
