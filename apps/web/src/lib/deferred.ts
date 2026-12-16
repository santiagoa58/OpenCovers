import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
import { t } from "@/i18n";

/**
 * Changes the engine cannot take back (a cancelled reservation, a party removed from the waitlist) are not sent at
 * once. The screen shows the result straight away, a toast offers Undo, and the request leaves when the window
 * closes. Until then nothing has happened on the server, so Undo costs nothing and no guest hears about a mistake.
 *
 * The queue lives in this module, not in a component: moving to another screen does not lose a change that waits.
 * Leaving the page, or hiding it, sends everything that waits at once.
 */

/** How long a change waits for Undo, in milliseconds. */
export const UNDO_WINDOW_MS = 6000;

let windowMs = UNDO_WINDOW_MS;

/** Tests shorten the window, or set it to 0 and call `flushDeferred`. Returns the previous value. */
export function setUndoWindow(ms: number): number {
  const previous = windowMs;
  windowMs = ms;
  return previous;
}

/** The window in use now. The assistant holds an approved cancel for as long. */
export function undoWindow(): number {
  return windowMs;
}

export interface DeferredChange {
  /** One change per record: a second change with the same id sends the first one at once. */
  id: string;
  /** What kind of change it is, so a screen can ask which of its records wait (`usePendingIds`). */
  kind: string;
  /** The record the change is about, as the screens know it (a reservation id, a waitlist entry id). */
  target: string;
  /** What the toast says: the change in the past tense, because that is what the screen shows. */
  message: string;
  /** Send the change. `keepalive` is true when the page is going away and the request must outlive it. */
  send: (opts: { keepalive: boolean }) => Promise<unknown>;
  /** Undo was pressed: nothing was sent. Put the screen back. */
  onUndo?: () => void;
  /** The change was sent and the server took it. `result` is what `send` resolved with. */
  onSent?: (result: unknown) => void;
  /** The change was sent and the server refused it. Put the screen back and say so. */
  onFailed?: (error: unknown) => void;
}

interface Waiting extends DeferredChange {
  timer: ReturnType<typeof setTimeout> | null;
  toastId: string | number;
}

const waiting = new Map<string, Waiting>();
const listeners = new Set<() => void>();
let snapshot: readonly Waiting[] = [];

function changed() {
  snapshot = [...waiting.values()];
  for (const listener of listeners) listener();
}

async function commit(id: string, keepalive: boolean): Promise<void> {
  const change = waiting.get(id);
  if (!change) return;
  if (change.timer) clearTimeout(change.timer);
  waiting.delete(id);
  toast.dismiss(change.toastId);
  // The record stays in `usePendingIds` until its callback has run, so a row that was hidden does not flash back
  // between the answer and the caller's update of what the screen holds.
  try {
    const result = await change.send({ keepalive });
    change.onSent?.(result);
  } catch (error) {
    change.onFailed?.(error);
  } finally {
    changed();
  }
}

function undo(id: string) {
  const change = waiting.get(id);
  if (!change) return;
  if (change.timer) clearTimeout(change.timer);
  waiting.delete(id);
  changed();
  change.onUndo?.();
}

/** Queue a change: show the toast with Undo now, send when the window closes. */
export function defer(change: DeferredChange): void {
  // A second change to the same record must not overtake the first.
  if (waiting.has(change.id)) void commit(change.id, false);
  listen();
  const toastId = toast.success(change.message, {
    // The toast leaves with the window. Sonner pauses its own clock on hover; ours does not, so the request is
    // never held back by a pointer resting on the toast, and `commit` dismisses the toast when it sends.
    duration: windowMs + 400,
    action: { label: t("common.undo"), onClick: () => undo(change.id) },
  });
  const entry: Waiting = { ...change, toastId, timer: null };
  waiting.set(change.id, entry);
  // A window of 0 never fires on its own: tests send with `flushDeferred`.
  if (windowMs > 0) entry.timer = setTimeout(() => void commit(change.id, false), windowMs);
  changed();
}

/** Send one waiting change now, if it waits. */
export function flushDeferredChange(id: string): Promise<void> {
  return commit(id, false);
}

/** Send everything that waits now. `keepalive` for a page that is going away. */
export function flushDeferred(keepalive = false): Promise<void> {
  return Promise.all([...waiting.keys()].map((id) => commit(id, keepalive))).then(() => undefined);
}

/** Press Undo on a waiting change from code (the toast does it for a person). True when something was waiting. */
export function undoDeferred(id: string): boolean {
  if (!waiting.has(id)) return false;
  const change = waiting.get(id) as Waiting;
  toast.dismiss(change.toastId);
  undo(id);
  return true;
}

/**
 * Drop everything without sending or undoing, and say how many changes that was. For when the person who made them
 * is no longer signed in (the server would refuse them, or take them in someone else's name), and for tests.
 */
export function resetDeferred(): number {
  const dropped = waiting.size;
  for (const change of waiting.values()) if (change.timer) clearTimeout(change.timer);
  waiting.clear();
  changed();
  return dropped;
}

export function isDeferred(id: string): boolean {
  return waiting.has(id);
}

/** The targets of the waiting changes of one kind, outside React (a cache overlay asks on every update). */
export function pendingTargets(kind: string): string[] {
  return snapshot.filter((change) => change.kind === kind).map((change) => change.target);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe outside React. Returns the unsubscribe. */
export const onDeferredChange = subscribe;

const targetsCache = new Map<string, { from: readonly Waiting[]; ids: string[] }>();

function targetsOf(kind: string): string[] {
  const cached = targetsCache.get(kind);
  if (cached && cached.from === snapshot) return cached.ids;
  const ids = pendingTargets(kind);
  // The same array while nothing of this kind changed, so a component does not re-render for another kind's change.
  const stable = cached && cached.ids.length === ids.length && cached.ids.every((id, i) => id === ids[i]) ? cached.ids : ids;
  targetsCache.set(kind, { from: snapshot, ids: stable });
  return stable;
}

/** The records of one kind whose change waits: a screen hides or greys them until the change is sent or undone. */
export function usePendingIds(kind: string): string[] {
  return useSyncExternalStore(
    subscribe,
    () => targetsOf(kind),
    () => targetsOf(kind),
  );
}

let listening = false;

// A request that waits must not be lost with the page. `pagehide` covers a closed tab and a navigation away;
// `visibilitychange` covers a phone that puts the browser in the background and never comes back to it.
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("pagehide", () => void flushDeferred(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushDeferred(true);
  });
}
