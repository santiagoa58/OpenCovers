import { useQuery } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import { InlineAlert } from "@/components/inline-alert";
import { NeedTableList } from "@/components/layouts/need-table";
import { openPlan } from "@/components/seating-plan/plan-entry";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Layouts, Table } from "@/lib/api";
import { previewLayoutChange } from "@/lib/assistant-api";
import { shortDate } from "@/lib/layout-words";
import { newlyWithoutTable } from "@/lib/layouts";
import { useAssistantStore } from "@/stores/assistant-store";
import { useBeside } from "./assistant-panel";
import { Row, Shift } from "./change-rows";
import { isLayout, type ToolCall } from "./changes";
import { layoutNotes, layoutRows, layoutSentence, type LayoutOutcome } from "./layout-changes";
import { useAssistantSession } from "./session";

/** A layout can change on another device while the card waits, so the card keeps asking what it would do. */
const REFRESH_MS = 20_000;

/** What a proposed change of the layouts would do as things are now. */
export function useLayoutChange(call: ToolCall, pending: boolean) {
  const { venueId } = useAssistantSession();
  return useQuery({
    queryKey: ["layout-proposal", venueId, call.id],
    queryFn: () => previewLayoutChange(venueId, { tool: call.name, input: call.input }),
    enabled: pending && isLayout(call),
    refetchInterval: REFRESH_MS,
  });
}

/** What will be true, the tables by name, and who will need another one. */
export function LayoutDetails({ outcome, tables }: { outcome: LayoutOutcome; tables: Table[] }) {
  const t = useT();
  const { subject, was, view } = outcome;
  const days = newlyWithoutTable(was, view);
  const uses = subject.kind === "now" || subject.kind === "planned";
  return (
    <>
      <dl className="space-y-2">
        <Row label={t("assistant.layout.then")} stacked>
          <span className="font-semibold">{layoutSentence(outcome)}</span>
        </Row>
        {layoutRows(outcome, tables).map(({ label, before, after }) => (
          <Row key={`${label} ${after}`} label={label} stacked>
            {before === undefined ? after : <Shift before={before} after={after} spoken={t("assistant.card.becomes", { before, after })} />}
          </Row>
        ))}
      </dl>
      {layoutNotes(outcome).map((note) => (
        <p key={note} className="mt-2 text-xs text-muted-foreground">
          {note}
        </p>
      ))}
      {days.length > 0 ? (
        <div className="mt-3">
          <NeedTableList days={days} hint={t("layouts.use.needHint")} />
        </div>
      ) : (
        uses && <p className="mt-2 text-xs text-muted-foreground">{t(view.needTable.length ? "layouts.use.nobodyElse" : "layouts.use.nobody")}</p>
      )}
    </>
  );
}

/** Under an applied change while parties need a table because of the layouts: the way to find them one. */
export function FindTables({ days }: { days: Layouts["needTable"] }) {
  const t = useT();
  const beside = useBeside();
  const setOpen = useAssistantStore((state) => state.setOpen);
  return (
    <InlineAlert
      quiet
      tone="warning"
      title={t("layouts.need", { count: days.reduce((sum, day) => sum + day.parties.length, 0) })}
      action={
        <Button
          size="sm"
          className="min-h-11 sm:min-h-8"
          onClick={() => {
            openPlan(days[0].date);
            // On a phone or a tablet the panel covers the seating plan.
            if (!beside) setOpen(false);
          }}
        >
          <SearchIcon aria-hidden="true" />
          {t("layouts.need.find")}
        </Button>
      }
    >
      {days.map((day) => t("layouts.need.on", { date: shortDate(day.date), count: day.parties.length })).join(" · ")}
    </InlineAlert>
  );
}
