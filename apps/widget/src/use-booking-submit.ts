import { useMemo, useState, type FormEvent } from "react";
import type { Created, FormChallenge, PublicApi } from "./api";
import { explain, type Explanation } from "./errors";
import { solveInBackground } from "./pow";
import { createSubmitter, createTicketSource } from "./submit";
import type { Choice } from "./use-booking-choice";
import type { Step } from "./use-booking-step";
import type { Details } from "./use-details";
import { checkDetails } from "./validate";

type Sending = null | { kind: "checking" } | { kind: "sending" };

/** The booking request with its solved challenge, and where it is: checking the challenge, sending, or idle. */
export function useSubmitting(api: PublicApi, challenge: FormChallenge) {
  const [sending, setSending] = useState<Sending>(null);
  const [tries, setTries] = useState(0);

  const submit = useMemo(() => {
    const tickets = createTicketSource({
      fetchChallenge: async () => {
        const result = await api.config();
        return result.ok ? result.value.challenge : null;
      },
      solve: (next) => {
        setTries(0);
        return solveInBackground(next, setTries);
      },
    });
    tickets.offer(challenge);
    return createSubmitter({
      takeTicket: tickets.take,
      newKey: () => crypto.randomUUID(),
      send: (key, fields, ticket) => {
        setSending({ kind: "sending" });
        return api.create(key, fields, ticket.challenge, ticket.solution);
      },
    });
  }, [api, challenge]);

  return { submit, sending, setSending, tries };
}

export type Submitting = ReturnType<typeof useSubmitting>;

/** The guest's details check and booking request. A rejected time sends the guest back to pick another. */
export function useBook(input: {
  submitting: Submitting;
  choice: Choice;
  details: Details;
  date: string;
  setNotice(notice: Explanation | null): void;
  setStep(step: Step): void;
  onDone(created: Created): void;
}) {
  const { submitting, choice, details, date, setNotice, setStep, onDone } = input;
  const { submit, sending, setSending } = submitting;

  return async function book(event: FormEvent) {
    event.preventDefault();
    if (sending || choice.party === "more") return;
    const found = checkDetails(details.name, details.contact);
    details.setErrors(found);
    if (found.name) return details.nameRef.current?.focus();
    if (found.contact) return details.contactRef.current?.focus();
    setNotice(null);
    setSending({ kind: "checking" });
    const result = await submit({
      date,
      time: choice.time,
      partySize: choice.party,
      name: details.name,
      contact: details.contact,
      commentary: details.note,
      honeypot: details.honeypot,
      ...(choice.zone ? { zone: choice.zone } : {}),
    });
    setSending(null);
    if (result.ok) return onDone(result.value);
    const explanation = explain(result.failure);
    setNotice(explanation);
    if (explanation.back === "time") {
      choice.setTime("");
      setStep("choose");
    }
  };
}
