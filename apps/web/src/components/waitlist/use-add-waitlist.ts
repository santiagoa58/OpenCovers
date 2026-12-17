import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { focusFirstError } from "@/lib/focus-first-error";
import { MAX_PARTY, announceAdded, knownEntryIds } from "./waitlist-add";

/** What is typed into the form; it starts over each time the dialog opens. */
export function useAddWaitlistFields(open: boolean) {
  const [partySize, setPartySize] = useState(2);
  const [zone, setZone] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");

  useEffect(() => {
    if (!open) return;
    setPartySize(2);
    setZone("");
    setName("");
    setContact("");
  }, [open]);

  // NaN while the number field of a large party is empty.
  const validParty = Number.isInteger(partySize) && partySize >= 1 && partySize <= MAX_PARTY;
  return { partySize, setPartySize, zone, setZone, name, setName, contact, setContact, validParty };
}

type Fields = ReturnType<typeof useAddWaitlistFields>;

/** Sends the party to the waitlist. The dialog stays open on a failure, so the reason stays in it. */
export function useAddWaitlist(venueId: string, open: boolean, fields: Fields, onAdded: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!fields.validParty) return focusFirstError(event.currentTarget as HTMLElement);
    setSubmitting(true);
    setFailure(null);
    const known = knownEntryIds(queryClient, venueId);
    try {
      const answer = await api.addWaitlist(venueId, {
        partySize: fields.partySize,
        zone: fields.zone || undefined,
        guest: { name: fields.name.trim() || undefined, contact: fields.contact.trim() || undefined },
      });
      queryClient.setQueryData(["waitlist", venueId], answer);
      void queryClient.invalidateQueries({ queryKey: ["waitlist", venueId] });
      announceAdded(queryClient, venueId, answer.entries, known, fields.name.trim());
      onAdded();
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setFailure(errorMessage(err, t("waitlist.add.failed")));
    } finally {
      setSubmitting(false);
    }
  }

  return { submit, submitting, failure };
}
