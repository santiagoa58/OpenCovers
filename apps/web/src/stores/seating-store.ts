import { z } from "zod";
import { create } from "zustand";
import type { PlanApply, SeatFirst } from "@/lib/api";
import type { GuestList } from "@/lib/guest-list";
import { EMPTY_PLAN, isEmptyPlan, planSchema, type Plan } from "@/lib/seating-draft";

/**
 * The unfinished seating plans of this device, one per restaurant and day, written to local storage on every edit so
 * a reload or a dropped phone does not lose an evening's work. This is guest data at rest, so it goes away as soon as
 * it can: when the plan is applied or discarded, when its day has passed, after a week without an edit, and when the
 * person signs out. A plan that is applied leaves only the person's instructions for the day: no guest's name or contact. Undo steps live in memory only.
 */

const PREFIX = "opencovers-seating:";
const OWNER = `${PREFIX}owner`;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

const SEAT_FIRST = ["biggest_groups", "most_guests", "most_parties"] as const satisfies readonly SeatFirst[];

/** A plan that was sent and whose answer never arrived: the exact request, so asking again cannot book anyone twice. */
export interface SentPlan {
  key: string;
  body: PlanApply;
}

const savedSchema = z.object({
  plan: planSchema,
  seatFirst: z.enum(SEAT_FIRST),
  editedAt: z.number(),
  sent: z
    .object({
      key: z.string(),
      body: z.custom<PlanApply>((value) => typeof value === "object" && value !== null),
    })
    .nullable(),
});
type Saved = z.infer<typeof savedSchema>;

export interface PlanEntry extends Saved {
  past: Plan[];
  future: Plan[];
  /** What the last edit was, when the next one may go on with it. */
  step?: string;
}

export const NO_ENTRY: PlanEntry = {
  plan: EMPTY_PLAN,
  seatFirst: "biggest_groups",
  editedAt: 0,
  sent: null,
  past: [],
  future: [],
};

/** A plan that was applied and that Undo would take back, while Undo asks first because guests would be emailed. */
export interface PendingUndo {
  venueId: string;
  body: PlanApply;
  /** The names of the guests an undo writes to. */
  emails: string[];
}

/** What saving a plan did, told until the person closes it. It outlives the worksheet, which has closed. */
export interface SavedPlan {
  date: string;
  /** New reservations made, and reservations that were changed. */
  booked: number;
  changed: number;
  /** Of those, the parties that wait for a table. */
  without: number;
  /** Guests written to. Null when the plan was sent before a reload, so it is not known. */
  emails: number | null;
  undo: PendingUndo | null;
}

/** A list the assistant read, waiting for a person to check it. Kept in memory only: it is gone with the page. */
export interface ReadList {
  /** The plan it is for (`planKey`). */
  key: string;
  list: GuestList;
  /**
   * The assistant that read it is waiting to hear what the person did with it: the parties added and the step they
   * were added in, or null when the list was closed with none.
   */
  answer?: (added: AddedList | null) => void;
}

export interface AddedList {
  count: number;
  /** The undoable step the parties went in, so the tables found for them are part of it. */
  step: string;
}

interface SeatingState {
  entries: Record<string, PlanEntry>;
  /** Local storage refused the last write: the plan is kept only while this page is open. */
  unsaved: boolean;
  undoing: PendingUndo | null;
  askUndo: (undo: PendingUndo | null) => void;
  saved: SavedPlan | null;
  showSaved: (saved: SavedPlan | null) => void;
  list: ReadList | null;
  showList: (list: ReadList | null) => void;
  /** One undoable step. */
  /** Edits that name the same `step` one after the other, such as each digit of a number, are one step. */
  edit: (key: string, change: (plan: Plan) => Plan, step?: string) => void;
  undo: (key: string) => void;
  redo: (key: string) => void;
  setSeatFirst: (key: string, seatFirst: SeatFirst) => void;
  setSent: (key: string, sent: SentPlan | null) => void;
  discard: (key: string) => void;
  /** The plan was saved: what it leaves (`keptAfterSave`) starts again as a plan of its own, without steps to undo. */
  keep: (key: string, plan: Plan) => void;
  /**
   * Drop the plans of this venue whose day has passed, and those nobody touched for a week. Only the open venue's day
   * is known: another one may be in a time zone where the same date has not ended.
   */
  sweep: (venueId: string, today: string) => void;
  /** Read one plan again after another tab of this browser wrote it. */
  reread: (key: string) => void;
  forget: () => void;
}

export const planKey = (venueId: string, date: string) => `${venueId}:${date}`;

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage)
      .filter((name) => name.startsWith(PREFIX) && name !== OWNER)
      .map((name) => name.slice(PREFIX.length));
  } catch {
    return [];
  }
}

function read(key: string): PlanEntry | null {
  try {
    const saved = savedSchema.safeParse(JSON.parse(localStorage.getItem(PREFIX + key) ?? "null"));
    return saved.success ? { ...saved.data, past: [], future: [] } : null;
  } catch {
    return null;
  }
}

function remove(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Nothing could be written there either.
  }
}

/** False when the browser keeps nothing for this page (private mode, storage full). */
function write(key: string, entry: PlanEntry): boolean {
  if (isEmptyPlan(entry.plan) && !entry.sent) {
    remove(key);
    return true;
  }
  const { plan, seatFirst, editedAt, sent } = entry;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ plan, seatFirst, editedAt, sent } satisfies Saved));
    return true;
  } catch {
    return false;
  }
}

function readAll(): Record<string, PlanEntry> {
  const entries: Record<string, PlanEntry> = {};
  for (const key of storedKeys()) {
    const entry = read(key);
    // A plan this build cannot read is no use to anybody, and it may name guests.
    if (entry) entries[key] = entry;
    else remove(key);
  }
  return entries;
}

/** The entry with the plan changed. Steps of one kind in a row (typing, say) count as one step to undo. */
function editEntry(entry: PlanEntry, change: (plan: Plan) => Plan, step: string | undefined): PlanEntry {
  const plan = change(entry.plan);
  if (JSON.stringify(plan) === JSON.stringify(entry.plan)) return entry;
  const goesOn = step !== undefined && step === entry.step;
  return { ...entry, plan, past: goesOn ? entry.past : [...entry.past, entry.plan], future: [], step };
}

function undoEntry(entry: PlanEntry): PlanEntry {
  const plan = entry.past.at(-1);
  if (!plan) return entry;
  return { ...entry, plan, past: entry.past.slice(0, -1), future: [entry.plan, ...entry.future], step: undefined };
}

function redoEntry(entry: PlanEntry): PlanEntry {
  const [plan, ...future] = entry.future;
  if (!plan) return entry;
  return { ...entry, plan, past: [...entry.past, entry.plan], future, step: undefined };
}

/** The plans to forget: those of a day gone by at this venue, and any that nobody touched for a long time. */
function expiredKeys(entries: Record<string, PlanEntry>, venueId: string, today: string, now: number): string[] {
  return Object.entries(entries)
    .filter(([key, entry]) => (key.startsWith(`${venueId}:`) && key.slice(-10) < today) || now - entry.editedAt > KEEP_MS)
    .map(([key]) => key);
}

// TODO(draft): `discard` also drops `sent`, the exact request of a plan whose answer never came. If that save did
// reach the server, nothing says so afterwards and entering the plan again gets a new key and books everybody
// twice. Do not discard while `sent` is set, or tell the person first (the banner, the worksheet button and the
// assistant tool all reach this).
export const useSeatingStore = create<SeatingState>()((set, get) => {
  const put = (key: string, change: (entry: PlanEntry) => PlanEntry) => {
    const before = get().entries[key] ?? NO_ENTRY;
    const entry = change(before);
    if (entry === before) return;
    const next = { ...entry, editedAt: Date.now() };
    set({
      entries: { ...get().entries, [key]: next },
      unsaved: !write(key, next),
    });
  };
  const drop = (keys: string[]) => {
    if (keys.length === 0) return;
    for (const key of keys) remove(key);
    set({
      entries: Object.fromEntries(Object.entries(get().entries).filter(([key]) => !keys.includes(key))),
      unsaved: false,
    });
  };
  return {
    entries: readAll(),
    unsaved: false,
    undoing: null,
    askUndo: (undoing) => set({ undoing }),
    saved: null,
    showSaved: (saved) => set({ saved }),
    list: null,
    showList: (list) => {
      // A list that leaves the screen without being added is one the person closed.
      const shown = get().list;
      if (shown?.answer && shown.answer !== list?.answer) shown.answer(null);
      set({ list });
    },
    edit: (key, change, step) => put(key, (entry) => editEntry(entry, change, step)),
    undo: (key) => put(key, undoEntry),
    redo: (key) => put(key, redoEntry),
    setSeatFirst: (key, seatFirst) => put(key, (entry) => ({ ...entry, seatFirst })),
    setSent: (key, sent) => put(key, (entry) => ({ ...entry, sent })),
    discard: (key) => drop([key]),
    keep: (key, plan) => {
      const before = get().entries[key] ?? NO_ENTRY;
      if (isEmptyPlan(plan)) drop([key]);
      else put(key, () => ({ ...NO_ENTRY, seatFirst: before.seatFirst, plan }));
    },
    sweep: (venueId, today) => {
      const now = Date.now();
      drop(expiredKeys(get().entries, venueId, today, now));
    },
    reread: (key) => {
      const entry = read(key);
      const { [key]: _old, ...others } = get().entries;
      set({ entries: entry ? { ...others, [key]: entry } : others });
    },
    forget: () => {
      for (const key of storedKeys()) remove(key);
      set({ entries: {}, unsaved: false, undoing: null, saved: null, list: null });
    },
  };
});

// Two tabs on the same plan: the one that did not write follows the one that did, instead of writing over it later.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(PREFIX) && event.key !== OWNER) useSeatingStore.getState().reread(event.key.slice(PREFIX.length));
  });
}

/**
 * Say who is signed in. The plans outlive the page, so a session that ended while the app was closed is no sign-out
 * anybody saw: if the next person here is somebody else, they must not find the plans of the one before.
 */
export function claimPlans(userId: string): void {
  try {
    if (localStorage.getItem(OWNER) !== userId) useSeatingStore.getState().forget();
    localStorage.setItem(OWNER, userId);
  } catch {
    // No storage: nothing was kept for anybody.
  }
}
