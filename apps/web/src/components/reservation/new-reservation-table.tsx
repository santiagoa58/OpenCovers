import { useId } from "react";
import { SparklesIcon } from "lucide-react";
import { cn } from "cn";
import { FieldMessage, FormSection } from "@/components/form-parts";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TablePicker } from "@/components/reservation/table-picker";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { holdTime } from "./new-reservation-model";
import type { NewReservation } from "./use-new-reservation";

/** The table: the engine picks it, unless the host wants a particular one. */
export function TableSection({ booking }: { booking: NewReservation }) {
  const t = useT();
  const heading = useId();
  const { draft, facts } = booking;
  return (
    <FormSection
      title={t("reservation.section.table")}
      titleId={heading}
      aside={
        facts.tables.length > 0 && (
          <SegmentedControl
            size="sm"
            label={t("reservation.auto.modeLabel")}
            value={draft.choosing ? "manual" : "auto"}
            onChange={(mode) => {
              draft.setRefusal(null);
              draft.setChoosing(mode === "manual");
            }}
            options={[
              { value: "auto", label: t("reservation.auto.auto") },
              { value: "manual", label: t("reservation.auto.manual") },
            ]}
          />
        )
      }
    >
      <TableBody booking={booking} headingId={heading} />
    </FormSection>
  );
}

function TableBody({ booking, headingId }: { booking: NewReservation; headingId: string }) {
  const t = useT();
  if (booking.facts.tables.length === 0) return <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>;
  if (booking.draft.choosing) return <ChosenTables booking={booking} headingId={headingId} />;
  return <AutoTable booking={booking} />;
}

function ChosenTables({ booking, headingId }: { booking: NewReservation; headingId: string }) {
  const t = useT();
  const { draft, facts } = booking;
  const { tableAvailability } = facts;
  return (
    <div data-fix="table" tabIndex={-1} className="space-y-3 outline-none">
      {tableAvailability.isError && <FieldMessage>{t("reservation.tableAvailability.failed")}</FieldMessage>}
      <p className="text-xs text-muted-foreground" data-testid="reservation-conflict-summary">
        {t("reservation.picker.window", { time: holdTime(facts.duration) })}
      </p>
      <TablePicker
        tables={facts.tables}
        selected={draft.selected}
        onChange={(next) => {
          draft.setRefusal(null);
          draft.setSelected(next);
        }}
        partySize={facts.validParty ? draft.partySize : 0}
        availability={tableAvailability.data?.tables}
        labelledBy={headingId}
        lockTaken
        checking={facts.validParty && tableAvailability.isPending}
      />
      {draft.tried && draft.selected.length === 0 && <FieldMessage>{t("reservation.selectTable")}</FieldMessage>}
      {facts.takenSelected && <FieldMessage>{t("reservation.tableAvailability.conflict", { minutes: facts.duration })}</FieldMessage>}
    </div>
  );
}

function AutoTable({ booking }: { booking: NewReservation }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { noTableFits } = booking.facts;
  const { guests } = booking;
  return (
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
          <span className="font-medium">{t("reservation.auto.noneFits", { guests, time: displayTime(booking.draft.time) })}</span>
        ) : (
          <>
            <span className="font-medium">{t("reservation.auto.title")}</span>{" "}
            <span className="text-muted-foreground">{t("reservation.auto.hint", { guests })}</span>
          </>
        )}
      </p>
    </div>
  );
}
