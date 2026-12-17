import type { Reason } from "./reservation-types";
import type { ShareOption } from "./seating-day-suggest";
import type { LeftOut } from "./seating-share";
import type { DayParty, FixEdit, FixKind } from "./seating-fixes";

export type PartyRef = { id: string } | { clientId: string };

export type SeatingProblem = { parties: PartyRef[]; fixes: { kind: FixKind; edits: (PartyRef & Omit<FixEdit, "ref">)[] }[] } & (
  | { kind: "no_table" }
  | { kind: "not_enough_seats"; time: string; guests: number; seats: number }
  /** Names the party that should give way and the first one it meets. However many it meets, its fixes settle them all. */
  | { kind: "table_clash"; tables: string[]; from: string; to: string }
  /** Held by a reservation of another day, such as one from last night that runs past midnight. */
  | { kind: "table_held"; tables: string[]; from: string; to: string }
  | { kind: "table_too_small"; tables: string[]; seats: number; guests: number }
  | { kind: "table_removed"; tables: string[] }
  /** The floor layout on at that time closes the tables, or offers them only joined with others (ADR-0032). */
  | { kind: "table_unavailable"; tables: string[]; reason: "closed" | "joined"; with?: string[]; until: string | null }
  | { kind: "not_bookable"; reason: Reason }
  | { kind: "reservation_changed" }
);

/** A problem before its fixes are worked out. */
export type ProblemBody = SeatingProblem extends infer P ? (P extends unknown ? Omit<P, "fixes"> : never) : never;

export interface SeatingAnswer {
  parties: (PartyRef & {
    time: string;
    partySize: number;
    durationMinutes: number;
    tables: string[];
    /** In a suggestion: its tables differ from the plan as sent. */
    moved: boolean;
    /** In a suggestion: it sits with other parties of the plan that arrive at the same time, to be joined into one party with them (ADR-0035). */
    joined: boolean;
    /** Without a table, and within the venue's overbooking allowance at that time. */
    overbooking: { guests: number; ceiling: number } | null;
  })[];
  problems: SeatingProblem[];
  summary: { parties: number; guests: number; busiest: { time: string; guests: number; seats: number } | null };
  suggestion: {
    /**
     * Offered, never applied: when the parties the plan adds do not all get a table with their visits as they are, the
     * longest one visit for all of them that seats more, how many it shortens, and how many are then still without one.
     */
    shorterVisits: { minutes: number; shortened: number; unseated: number } | null;
    /** What sharing the suggestion did under the person's instructions: how many parties and guests, at which tables. */
    sharing: { parties: number; guests: number; tables: string[] } | null;
    /** Each party free to move that is still without a table, and why. */
    leftOut: (PartyRef & { reason: LeftOut })[];
    /** Offered, never applied: letting the smallest parties share tables, with what it would do. */
    shareOption: ShareOption | null;
  } | null;
}

export interface Entry extends DayParty {
  key: PartyRef;
  /** Its visit in minutes, as stored or sent. A party that sits past it holds its tables longer (`end`). */
  stay: number;
  /** The plan gives it other tables. */
  relocated: boolean;
  /** The plan puts it somewhere other than where it is stored, or it is new. */
  touched: boolean;
  /** Its arrival or its size is the plan's, so the venue's booking rules apply to it. */
  judged: boolean;
  stale: boolean;
  /** It may be joined with others under the instructions: it is not at its table yet (ADR-0035). */
  joinable: boolean;
}
