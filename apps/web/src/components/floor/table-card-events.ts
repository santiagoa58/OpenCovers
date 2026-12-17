import type { CardOpen } from "./use-card-open";

const OPEN_DELAY = 250;
const CLOSE_DELAY = 150;

const isAnchor = (node: EventTarget | null) => node instanceof Element && Boolean(node.closest("[data-table-card-anchor]"));

/** An action from the card or the table that closes the card first. */
export function closingFirst<A extends unknown[]>(card: CardOpen, action?: (...args: A) => void) {
  if (!action) return undefined;
  return (...args: A) => {
    card.hide();
    action(...args);
  };
}

/** The mouse opens the card after a short hover; dragging the table closes it and keeps it closed until the drop. */
function pointerEvents(card: CardOpen) {
  return {
    onPointerEnter: (e: React.PointerEvent) => {
      card.lastPointer.current = e.pointerType;
      if (e.pointerType === "mouse") card.schedule(true, OPEN_DELAY);
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") card.schedule(false, CLOSE_DELAY);
    },
    onPointerDown: (e: React.PointerEvent) => {
      card.lastPointer.current = e.pointerType;
    },
    onDragStart: () => {
      card.dragging.current = true;
      card.hide();
    },
    onDragEnd: () => {
      card.dragging.current = false;
    },
  };
}

function isFocusVisible(e: React.FocusEvent): boolean {
  try {
    return e.currentTarget.matches(":focus-visible");
  } catch {
    // Browsers without :focus-visible support: treat focus as keyboard focus.
    return true;
  }
}

/** A click, a tap, the focus and Enter on the table: open the reservation, or show the card. */
function pressEvents(card: CardOpen, onOpen?: () => void) {
  const openReservation = closingFirst(card, onOpen);
  return {
    onClick: () => {
      // With somewhere to open, a click or a tap goes there; the card is the glance before it.
      if (openReservation) {
        openReservation();
        return;
      }
      // A mouse click already has the card open from hover; only touch and pen toggle on tap.
      if (card.lastPointer.current === "mouse") return;
      if (card.open) card.hide();
      else card.show();
    },
    onFocus: (e: React.FocusEvent) => {
      if (isFocusVisible(e)) card.show();
    },
    onBlur: (e: React.FocusEvent) => {
      if (!card.inCard(e.relatedTarget)) card.hide();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (openReservation) {
        openReservation();
        return;
      }
      card.focusCard.current = true;
      if (card.open) card.contentRef.current?.focus();
      else card.show();
    },
  };
}

/** One controlled popover serves every input on the table it wraps. */
export function anchorEvents(card: CardOpen, onOpen?: () => void) {
  return { ...pointerEvents(card), ...pressEvents(card, onOpen) };
}

/** The card stays open while the pointer or the focus is in it. */
export function contentEvents(card: CardOpen) {
  return {
    onOpenAutoFocus: (e: Event) => {
      if (!card.focusCard.current) e.preventDefault();
    },
    onCloseAutoFocus: (e: Event) => e.preventDefault(),
    onInteractOutside: (e: Event) => {
      // A tap on a table is handled by that table (toggle), not by outside-dismiss.
      if (isAnchor(e.target)) e.preventDefault();
    },
    onPointerEnter: card.stopTimer,
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") card.schedule(false, CLOSE_DELAY);
    },
    onBlur: (e: React.FocusEvent) => {
      if (!card.inCard(e.relatedTarget) && !isAnchor(e.relatedTarget)) card.hide();
    },
  };
}
