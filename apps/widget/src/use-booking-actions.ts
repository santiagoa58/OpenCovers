import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Failure, GuestChanges, PublicReservation, SelfServiceApi } from "./api";
import { explainSelfService, type Explanation } from "./errors";
import { createKeyedAction } from "./submit";

export type Mode = "view" | "edit" | "cancel";

export type Notice = Explanation & { ok?: boolean };

/** What the guest typed into the edit form, reset to the booking whenever the booking is read again. */
export function useBookingForm(view: PublicReservation) {
  const [party, setParty] = useState(view.partySize);
  const [note, setNote] = useState(view.commentary);

  useEffect(() => {
    setParty(view.partySize);
    setNote(view.commentary);
  }, [view]);

  return { party, setParty, note, setNote };
}

export type BookingForm = ReturnType<typeof useBookingForm>;

/** The screen shown, and whether the guest has moved off the first one (only then does the heading take focus). */
export function useMode() {
  const [mode, setModeState] = useState<Mode>("view");
  const [moved, setMoved] = useState(false);
  const setMode = (next: Mode) => {
    setMoved(true);
    setModeState(next);
  };
  return { mode, moved, setMode };
}

/** The changes that differ from the booking, empty when the guest changed nothing. */
function changesOf(view: PublicReservation, form: BookingForm): GuestChanges {
  const changes: GuestChanges = {};
  if (form.party !== view.partySize) changes.partySize = form.party;
  if (form.note.trim() !== view.commentary) changes.commentary = form.note.trim();
  return changes;
}

function useKeyedActions(api: SelfServiceApi, newKey: () => string) {
  const modify = useMemo(
    () =>
      createKeyedAction({
        newKey,
        send: (key, payload: { version: number; changes: GuestChanges }) =>
          api.modify(key, payload.version, payload.changes),
      }),
    [api, newKey],
  );
  const cancel = useMemo(() => createKeyedAction({ newKey, send: (key) => api.cancel(key) }), [api, newKey]);
  return { modify, cancel };
}

interface ActionsInput {
  api: SelfServiceApi;
  view: PublicReservation;
  form: BookingForm;
  newKey(): string;
  setMode(mode: Mode): void;
  onView(view: PublicReservation, closedByEngine?: boolean): void;
  onInvalid(): void;
  onCancelled(view: PublicReservation): void;
}

/** What to do with a failed change or cancel: show its notice, or read the booking again when it moved on. */
function useFailureHandler(input: ActionsInput, setNotice: (notice: Notice | null) => void) {
  const { api, setMode, onView, onInvalid } = input;

  async function reread(closedByEngine: boolean) {
    const result = await api.read();
    if (result.ok) onView(result.value, closedByEngine);
    else if (explainSelfService(result.failure).kind === "invalid") onInvalid();
  }

  return async function fail(failure: Failure) {
    const outcome = explainSelfService(failure);
    if (outcome.kind === "invalid") return onInvalid();
    if (outcome.kind === "notice") return setNotice(outcome.notice);
    await reread(outcome.kind === "closed");
    setMode("view");
    if (outcome.kind === "changed") setNotice({ message: "manage.changed" });
  };
}

/** The guest's two requests, save and cancel, with the notice and busy state they share. */
export function useBookingActions(input: ActionsInput) {
  const { api, view, form, newKey, setMode, onView, onCancelled } = input;
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const { modify, cancel } = useKeyedActions(api, newKey);
  const fail = useFailureHandler(input, setNotice);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const changes = changesOf(view, form);
    if (Object.keys(changes).length === 0) return setNotice({ message: "manage.nothingChanged" });
    setNotice(null);
    setBusy(true);
    const result = await modify({ version: view.version, changes });
    setBusy(false);
    if (!result.ok) return fail(result.failure);
    onView(result.value);
    setMode("view");
    setNotice({ message: "manage.saved", ok: true });
  }

  async function confirmCancel() {
    if (busy) return;
    setNotice(null);
    setBusy(true);
    const result = await cancel(undefined);
    setBusy(false);
    if (result.ok) return onCancelled(result.value);
    await fail(result.failure);
  }

  return { notice, setNotice, busy, save, confirmCancel };
}
