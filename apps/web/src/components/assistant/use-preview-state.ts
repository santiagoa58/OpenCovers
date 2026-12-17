import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTables } from "@/hooks/use-tables";
import { useWaitlist } from "@/hooks/use-waitlist";
import { useT, type MessageKey, type Translate } from "@/i18n";
import { api } from "@/lib/api";
import { changeKind, isLayout, modifyRows, reservationIdOf, text, type ChangeKind, type ToolCall } from "./changes";
import { layoutRefusal } from "./layout-changes";
import { useAssistantSession } from "./session";
import { useLayoutChange } from "./use-layout-change";
import { useManyReservations } from "./use-many-reservations";
import { useReservationChanges } from "./use-reservation-changes";
import { useSetupChange } from "./use-setup-change";

/** What the card needs of a query to know whether it is still reading, and why it could not. */
interface Readable {
  data: unknown;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/** The reservation or the waitlist entry a change is about. */
function useSubject(call: ToolCall, kind: ChangeKind) {
  const { venueId, remember } = useAssistantSession();
  const reservationId = reservationIdOf(call);
  const reservation = useQuery({
    queryKey: ["reservation", venueId, reservationId],
    queryFn: () => api.getReservation(venueId, reservationId as string),
    enabled: Boolean(reservationId),
  });

  useEffect(() => {
    if (reservation.data) remember(call.id, reservation.data);
  }, [call.id, reservation.data, remember]);

  const onWaitlist = kind === "waitlistSeat" || kind === "waitlistRemove";
  const waitlist = useWaitlist(onWaitlist ? venueId : null, text(call.input.date));
  const entry = waitlist.data?.entries.find((item) => item.id === text(call.input.entryId));
  return { reservation, entry, onWaitlist, read: chooseRead(reservationId, reservation, onWaitlist, waitlist) };
}

/** The one query the card waits for, when it is about a reservation or an entry. */
function chooseRead<A, B>(reservationId: string | undefined, reservation: A, onWaitlist: boolean, waitlist: B): A | B | null {
  if (reservationId) return reservation;
  if (onWaitlist) return waitlist;
  return null;
}

/** Still reading the reservation or the entry. A waitlist is read again while the entry is not in it. */
function stillReading(read: Readable | null, onWaitlist: boolean, found: boolean): boolean {
  if (!read) return false;
  if (!read.data) return true;
  return onWaitlist && !found && read.isFetching;
}

/** A query that has nothing to show and is not on its way to it. */
function failure(query: Readable | null): unknown {
  return query && !query.data && !query.isFetching ? query.error : null;
}

/** A bulk change with nothing in it, or whose reservations could not all be read, cannot be applied. */
function bulkHasNothing(many: ReturnType<typeof useManyReservations>): boolean {
  return many.loading || many.missing > 0 || many.reservations.length === 0;
}

/** Why the change cannot be applied, in words. */
function blockedWords(
  t: Translate,
  refused: MessageKey | undefined,
  layout: ReturnType<typeof useLayoutChange>,
  places: ReturnType<typeof useReservationChanges>,
): string | undefined {
  if (refused) return t(refused);
  if (layout.data?.ok === false) return layoutRefusal(layout.data, false);
  // Worked out again as the day is now, it no longer works: the assistant has to propose it again.
  return places.data?.ok === false ? t("assistant.card.placesStale") : undefined;
}

/** The change the server works out for the card, when it is one of those: a change of the layouts or of where parties sit. */
function proposalOf(call: ToolCall, layout: Readable, places: Readable): Readable | null {
  if (isLayout(call)) return layout;
  return call.name === "changeReservations" ? places : null;
}

/** Everything the card of a change that waits for the person needs to know before it shows its details. */
export function usePreviewState(call: ToolCall) {
  const t = useT();
  const { venueId, reportReady } = useAssistantSession();
  const kind = changeKind(call);
  const setup = useSetupChange(call);
  const many = useManyReservations(call);
  const layout = useLayoutChange(call, true);
  const places = useReservationChanges(call, true);
  const proposal = proposalOf(call, layout, places);
  const tables = useTables(venueId).data?.tables ?? [];
  const { reservation, entry, onWaitlist, read } = useSubject(call, kind);

  const error = setup.error ?? failure(proposal) ?? failure(read);
  const missing = Boolean(error);
  const waiting = !missing && (!setup.ready || (proposal !== null && !proposal.data) || stillReading(read, onWaitlist, Boolean(entry)));
  const refused = setup.blocked ?? (onWaitlist && !waiting && !entry ? "assistant.refused.notOnWaitlist" : undefined);
  const blocked = blockedWords(t, refused, layout, places);
  const edits = kind === "modify" || kind === "move";
  const nothingToDo =
    setup.changesNothing ||
    (call.name === "changeManyReservations" && bulkHasNothing(many)) ||
    (edits && reservation.data !== undefined && modifyRows(call, reservation.data, tables).length === 0);
  const ready = !waiting && !missing && !blocked && !nothingToDo;
  useEffect(() => reportReady(call.id, ready), [call.id, ready, reportReady]);

  const again = () => {
    if (proposal) void proposal.refetch();
    else if (read) void read.refetch();
    else setup.again();
  };
  return { kind, setup, many, layout, places, reservation, entry, tables, onWaitlist, error, missing, waiting, blocked, ready, again };
}
