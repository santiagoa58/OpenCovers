import { useId, type ReactElement } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useT } from "@/i18n";
import { TableCardBody, type CardTable } from "./table-card-body";
import { anchorEvents, closingFirst, contentEvents } from "./table-card-events";
import { useCardOpen } from "./use-card-open";

/**
 * Wraps one table node of the floor plan (the single child, which keeps its own layout, drag and
 * click behaviour) and shows the reservation behind an occupied table in a small card.
 *
 * One controlled popover serves every input: mouse hover (after a short delay), keyboard focus,
 * Enter on the focused table (also moves focus into the card) and a tap on touch screens.
 * Dragging the table closes the card and keeps it closed until the drag ends.
 */
export function FloorTableCard({
  venueId,
  table,
  tableNames,
  enabled,
  onMoveRequest,
  onOpen,
  onQuickStatus,
  children,
}: {
  venueId?: string;
  table: CardTable;
  tableNames: Record<string, string>;
  enabled: boolean;
  /** Adds a "Move to…" button to the card, which closes it and calls this. */
  onMoveRequest?: () => void;
  /** A click, a tap or Enter on the table: open the reservation, where everything can be done. */
  onOpen?: () => void;
  /** Adds the one-tap action to the card: seat the party that is due, or end the visit of the one seated. */
  onQuickStatus?: (status: "seated" | "attended") => void;
  children: ReactElement;
}) {
  const t = useT();
  const reservationId = table.reservationId;
  const card = useCardOpen();
  const contentId = useId();

  if (!enabled || !venueId || !reservationId) return children;

  return (
    <Popover
      open={card.open}
      onOpenChange={(next) => {
        if (next) card.show();
        else card.hide();
      }}
    >
      <PopoverAnchor
        asChild
        data-table-card-anchor=""
        aria-describedby={card.open ? contentId : undefined}
        {...anchorEvents(card, onOpen)}
      >
        {children}
      </PopoverAnchor>
      <PopoverContent
        id={contentId}
        ref={card.contentRef}
        side="top"
        aria-label={t("floor.card.label", { name: table.guestName || table.name })}
        {...contentEvents(card)}
      >
        <TableCardBody
          venueId={venueId}
          reservationId={reservationId}
          table={table}
          tableNames={tableNames}
          open={card.open}
          actions={{
            onClose: card.hide,
            onMoveRequest: closingFirst(card, onMoveRequest),
            onOpen: closingFirst(card, onOpen),
            onQuickStatus: closingFirst(card, onQuickStatus),
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
