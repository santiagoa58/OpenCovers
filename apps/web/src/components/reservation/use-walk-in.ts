import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useNavigation } from "@/components/layout/navigation";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { api, type TableJoin } from "@/lib/api";
import { partySizeError, type Refusal, type RefusalFix } from "./refusal";
import { useWalkInTable } from "./use-walk-in-table";
import { EMPTY_WALK_IN, focusPartySize, walkInRefusal, type WalkInValues } from "./walk-in-model";

type WalkInOptions = {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tableId?: string;
  tableName?: string;
  joined?: TableJoin;
};

/** What the host has typed and chosen so far; it starts over each time the dialog opens. */
function useWalkInState(open: boolean) {
  const [partySize, setPartySize] = useState(2);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The table that was tapped can be given up for any free one when it turns out to be taken or too small.
  const [anyTable, setAnyTable] = useState(false);
  const form = useForm<WalkInValues>({ defaultValues: EMPTY_WALK_IN });
  const { reset } = form;

  useEffect(() => {
    if (!open) return;
    reset(EMPTY_WALK_IN);
    setPartySize(2);
    setTried(false);
    setRefusal(null);
    setAnyTable(false);
  }, [open, reset]);

  // A new size is a new try: what was refused for the old one no longer applies.
  const changeParty = (next: number) => {
    setRefusal(null);
    setPartySize(next);
  };

  return { form, partySize, changeParty, tried, setTried, refusal, setRefusal, anyTable, setAnyTable };
}

// TODO(floor): after a walk-in is seated only agenda, availability and floor are read again, not table-availability, pacing
// and preshift, so the table picker and the busy strip can still show the seated walk-in's table as free for up to 30
// seconds. Use the same keys as useRunAction.
/** The walk-in form: the party, the table, what the engine refused and the ways out of it. */
export function useWalkIn({ venueId, open, onOpenChange, tableId, tableName, joined }: WalkInOptions) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const nav = useNavigation();
  const { form, partySize, changeParty, tried, setTried, refusal, setRefusal, anyTable, setAnyTable } = useWalkInState(open);
  const partyRef = useRef<HTMLElement>(null);
  const table = useWalkInTable(venueId, { id: tableId, name: tableName, joined }, anyTable);
  const partyError = partySizeError(partySize);
  const guests = t("common.guests", { count: partySize });

  function fix(way: RefusalFix) {
    // Looking at the party size changes nothing yet, so its reason stays; the other ways out settle it.
    if (way !== "party") setRefusal(null);
    if (way === "anyTable") setAnyTable(true);
    if (way === "party") focusPartySize(partyRef.current);
    if (way === "waitlist") {
      onOpenChange(false);
      nav?.goTo("waitlist");
    }
  }

  async function submit(values: WalkInValues) {
    setTried(true);
    setRefusal(null);
    if (partyError) {
      setRefusal({ title: t("reservation.refused.party"), reason: partyError, fixes: ["party"] });
      return;
    }
    try {
      const created = await api.walkIn(venueId, {
        partySize,
        tables: table.tableIds.length > 0 ? table.tableIds : undefined,
        guest: { name: values.name || undefined, contact: values.contact || undefined, consent: values.consent },
      });
      for (const key of ["agenda", "availability", "floor"]) await queryClient.invalidateQueries({ queryKey: [key, venueId] });
      announceCreated(created, t("reservation.walkIn.done"));
      onOpenChange(false);
    } catch (err) {
      setRefusal(walkInRefusal(err, table.tableName, guests, Boolean(nav)));
    }
  }

  return {
    form,
    table,
    partySize,
    changeParty,
    partyRef,
    partyError,
    tried,
    // Said only while the size itself is fine: a missing size has its own message.
    tight: table.seats !== null && !partyError && partySize > table.seats,
    refusal,
    fix,
    submit: form.handleSubmit(submit),
    noHours: useNoOpeningHours(venueId),
  };
}
