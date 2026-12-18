import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { FloorTable } from "@/lib/api";
import { nowTime } from "@/lib/date";
import { useTimeDisplay } from "@/lib/time-format";
import { PrintToggles, ScopePicker, ServicePicker, TimePicker } from "./print-options";
import { enterPrintMode, exitPrintMode, type PrintScope } from "./print-model";
import { PrintPreview } from "./print-preview";
import { ReservationPrintSheet } from "./print-sheet";
import { usePrintRows } from "./use-print-rows";

/**
 * One print flow on Agenda and Floor plan. Reports are rendered in a dedicated
 * body-level print root; the page, floor canvas, charts and modal never print.
 */
export function PrintReservationsDialog({
  venueId,
  date,
  initialScope = "day",
  initialTime,
  floorTables,
  onClose,
}: {
  venueId: string;
  date: string;
  initialScope?: PrintScope;
  initialTime?: string;
  floorTables?: FloorTable[];
  onClose: () => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const [scope, setScope] = useState<PrintScope>(initialScope);
  const [time, setTime] = useState(initialTime ?? nowTime);
  const [service, setService] = useState("");
  // TODO(print): The "include cancelled and no-show" choice stays on when the scope changes and is easy to leave on by
  // mistake. The printout then mixes cancelled rows in time order with real ones and nothing on paper marks them as
  // dead except one word in the last column. Reset it when the scope changes and set the dead rows apart on the sheet.
  const [includeInactive, setIncludeInactive] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(true);

  useEffect(() => {
    enterPrintMode();
    return exitPrintMode;
  }, []);

  const list = usePrintRows({ venueId, date, scope, time, service, includeInactive, initialTime, floorTables });
  const { rows } = list;
  const ready = !list.loading && !list.error && rows.length > 0;
  const summaries: Record<PrintScope, string> = {
    time: t("preshift.print.rangeTime", { time: displayTime(time) }),
    service: t("preshift.print.rangeService", { service: list.selectedService }),
    day: t("preshift.print.rangeDay"),
  };
  const summary = summaries[scope];

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="sm:max-w-xl" aria-describedby="reservation-print-description">
          <DialogHeader>
            <DialogTitle>{t("preshift.print.dialogTitle")}</DialogTitle>
            <DialogDescription id="reservation-print-description">
              {t("preshift.print.dialogDescription")}
            </DialogDescription>
          </DialogHeader>

          <ScopePicker scope={scope} onChange={setScope} />
          {scope === "service" && <ServicePicker services={list.services} value={list.selectedService} onChange={setService} />}
          {scope === "time" && <TimePicker value={time} onChange={setTime} />}
          <PrintToggles
            showInactive={scope !== "time"}
            includeInactive={includeInactive}
            onInactiveChange={setIncludeInactive}
            includeNotes={includeNotes}
            onNotesChange={setIncludeNotes}
          />
          <PrintPreview
            date={date}
            summary={summary}
            rows={rows}
            loading={list.loading}
            error={list.error}
            retrying={list.retrying}
            onRetry={list.retry}
          />

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
            <Button disabled={!ready} onClick={() => ready && window.print()}>
              <PrinterIcon className="size-4" />
              {t("preshift.print.printList")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {createPortal(
        <ReservationPrintSheet date={date} range={summary} rows={rows} includeNotes={includeNotes} />,
        document.body,
      )}
    </>
  );
}
