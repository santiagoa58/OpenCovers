import { useId, useState } from "react";
import { CircleAlertIcon } from "lucide-react";
import { FormSection } from "@/components/form-parts";
import { TablePicker } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import type { EditTables } from "./use-edit-tables";

type Needed = Extract<EditTables, { needed: true }>;

/**
 * The table of an edit, shown only when the tables the party holds will not do at the new time or size. It says why
 * in one line and names the free table picked instead, which the host can change; with none free, it offers the
 * nearest free times of the day.
 */
export function EditTableSection({ tables, time, partySize, onTime }: { tables: Needed; time: string; partySize: number; onTime: (time: string) => void }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const heading = useId();
  const [choosing, setChoosing] = useState(false);
  const guests = t("common.guests", { count: partySize });
  const nameOf = (ids: string[]) => ids.map((id) => tables.tables.find((table) => table.id === id)?.name ?? id).join(" + ");
  const why = tables.reason === "taken"
    ? t("reservation.edit.heldTaken", { tables: nameOf(tables.held), time: displayTime(time) })
    : t("reservation.edit.heldSmall", { tables: nameOf(tables.held), guests });
  return (
    <FormSection title={t("reservation.section.table")} titleId={heading}>
      <div data-testid="edit-table" className="space-y-3">
        {tables.picked.length > 0 ? (
          <>
            <p className="text-sm">
              <span className="text-muted-foreground">{why}</span>{" "}
              {!choosing && <span className="font-medium">{t("reservation.edit.picked", { tables: nameOf(tables.picked) })}</span>}
            </p>
            {choosing ? (
              <TablePicker
                tables={tables.tables}
                selected={tables.selected}
                onChange={tables.choose}
                partySize={partySize}
                availability={tables.availability}
                ownTables={tables.held}
                keeps={tables.keeps}
                labelledBy={heading}
                lockTaken
              />
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => setChoosing(true)}>
                {t("reservation.edit.chooseOther")}
              </Button>
            )}
          </>
        ) : (
          <NoneFree why={why} tables={tables} time={time} guests={guests} onTime={onTime} />
        )}
      </div>
    </FormSection>
  );
}

function NoneFree({ why, tables, time, guests, onTime }: { why: string; tables: Needed; time: string; guests: string; onTime: (time: string) => void }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <div role="status" className="space-y-2.5 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-3 text-sm">
      <p className="flex items-start gap-2">
        <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          <span className="text-muted-foreground">{why}</span>{" "}
          <span className="font-medium">
            {tables.freeTimes.length > 0
              ? t("reservation.edit.noneFree", { guests, time: displayTime(time) })
              : t("reservation.edit.noneThatDay", { guests })}
          </span>
        </span>
      </p>
      {tables.freeTimes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{t("reservation.edit.freeTimes")}</span>
          {tables.freeTimes.map((free) => (
            <Button key={free} type="button" variant="outline" size="sm" onClick={() => onTime(free)}>
              {t("reservation.time.useNearest", { time: displayTime(free) })}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
