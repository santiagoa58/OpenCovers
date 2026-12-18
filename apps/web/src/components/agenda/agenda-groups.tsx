import { ChevronRightIcon, Trash2Icon } from "lucide-react";
import { cn } from "cn";
import type { useReservationActions } from "@/hooks/use-reservation-actions";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AnimatedRows } from "@/components/ui/motion-list";
import { Ticker } from "@/components/ui/ticker";
import { useNavigation } from "@/components/layout/navigation";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { ReservationRow } from "./reservation-row";
import type { RowTargets } from "./use-row-targets";

/** Only a cancelled or no-show reservation can be deleted, and only by an admin (ADR-0037). */
const deletable = (r: Reservation) => r.status === "cancelled" || r.status === "no_show";
const useCanDelete = () => useNavigation()?.role === "admin";

type RowListProps = {
  items: Reservation[];
  tableNames: Map<string, string>;
  targets: RowTargets;
  actions: ReturnType<typeof useReservationActions>;
  readOnly: boolean;
  /** The floor layout on at a booking's time does not offer its tables. */
  isDisplaced: (r: Reservation) => boolean;
  /** The list is being narrowed by a search: rows that no longer match go at once. */
  searching: boolean;
};

function RowList({ items, tableNames, targets, actions, readOnly, isDisplaced, searching }: RowListProps) {
  const { setAssigning, setCancelling, setEditing, setTracing, setOpenId, setDeleting } = targets;
  const canDelete = useCanDelete() && !readOnly;
  return (
    <ul className="@container/agenda relative divide-y overflow-hidden rounded-xl border bg-card">
      <AnimatedRows quick={searching}>
      {items.map((r) => (
        <ReservationRow
          key={r.id}
          reservation={r}
          tableNames={tableNames}
          onAssign={() => setAssigning(r)}
          onCancel={() => setCancelling(r)}
          onStatus={(status) => void actions.setStatus(r, status, { onNeedsTable: () => setAssigning(r) })}
          onEdit={() => setEditing(r)}
          onTrace={() => setTracing(r)}
          onDelete={canDelete && deletable(r) ? () => setDeleting([r]) : undefined}
          onOpen={() => setOpenId(r.id)}
          needsNewTable={isDisplaced(r)}
          readOnly={readOnly}
        />
      ))}
      </AnimatedRows>
    </ul>
  );
}

const sumCovers = (items: Reservation[]) => items.reduce((n, r) => n + r.partySize, 0);

export function ServiceGroup({ service, ...list }: RowListProps & { service: string }) {
  const t = useT();
  return (
    <section className="animate-fade space-y-2">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="font-display text-lg first-letter:uppercase">{service || t("agenda.service")}</h2>
        <Ticker value={`${list.items.length}:${sumCovers(list.items)}`} className="text-sm text-muted-foreground tabular-nums">
          {t("agenda.bookings", { count: list.items.length })} · {t("agenda.covers", { count: sumCovers(list.items) })}
        </Ticker>
      </div>
      <RowList {...list} />
    </section>
  );
}

/** The cancelled and the no-shows, folded under the day's list. An admin can delete them all from its header. */
export function GoneGroup({ open, onToggle, ...list }: RowListProps & { open: boolean; onToggle: () => void }) {
  const t = useT();
  const canDelete = useCanDelete() && !list.readOnly;
  // TODO(agenda): "Delete all" takes every cancelled row, including originals a joined party replaced. An admin who
  // clears the day's cancellations also deletes the history the join keeps to take the party apart again.
  const rows = list.items.filter(deletable);
  return (
    <Collapsible asChild open={open} onOpenChange={onToggle}>
      <section className="space-y-2" data-testid="agenda-gone">
        <div className="flex items-center gap-2">
          <CollapsibleTrigger className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-left text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <ChevronRightIcon className={cn("size-4 shrink-0 transition-transform duration-base", open && "rotate-90")} aria-hidden="true" />
            {t("agenda.gone", { count: list.items.length })}
          </CollapsibleTrigger>
          {canDelete && rows.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-muted-foreground"
              aria-label={t("agenda.deleteAllLabel", { count: rows.length })}
              onClick={() => list.targets.setDeleting(rows)}
            >
              <Trash2Icon aria-hidden="true" />
              {t("agenda.deleteAll")}
            </Button>
          )}
        </div>
        <CollapsibleContent className="animate-reveal">
          <RowList {...list} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

export function NoMatches({ onClear }: { onClear: () => void }) {
  const t = useT();
  return (
    <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center">
      <p className="font-medium">{t("agenda.noMatches")}</p>
      <Button variant="link" className="mt-1" onClick={onClear}>
        {t("agenda.clearFilters")}
      </Button>
    </div>
  );
}

export function DaySummary({ bookings, covers }: { bookings: number; covers: number }) {
  const t = useT();
  return (
    <p className="px-1 text-sm text-muted-foreground tabular-nums" data-testid="agenda-summary">
      <Ticker value={`${bookings}:${covers}`}>
        {t("agenda.bookings", { count: bookings })} · {t("agenda.covers", { count: covers })}
      </Ticker>
    </p>
  );
}
