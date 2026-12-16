import type { toApi } from "../src/http/reservation-view";
import type { errorBody } from "../src/lib/errors";
import type { FloorTable } from "../src/lib/floor-plan";
import type { PacingService } from "../src/lib/pacing";
import type { AvailabilitySlot } from "../src/lib/reservation-types";
import type { FixEdit, FixKind } from "../src/lib/seating-fixes";
import type { TableAvailability } from "../src/lib/table-availability";
import type { SeatingAnswer, SeatingProblem } from "../src/lib/seating-check-types";

/** What a refusal carries on top of whatever the call answers when it works. */
export type ApiError = Partial<ReturnType<typeof errorBody>>;

/** A call as the tests see it: the status and the body as the API sent it, which is the answer or the refusal. */
export interface Reply<T> {
  status: number;
  body: T & ApiError;
}

/** A reservation as the staff API sends it. */
export type ReservationBody = ReturnType<typeof toApi>;

/** A party of a plan, sent or answered, is named by `id` when it is stored and by `clientId` when it is new. */
export interface PartyName {
  id?: string;
  clientId?: string;
}

export interface PlanFix {
  kind: FixKind;
  edits: (PartyName & Omit<FixEdit, "ref">)[];
}

/** A problem of the check, read by the fields the kinds share. The fields of one kind are read in the tests of that kind. */
export interface PlanProblem {
  kind: SeatingProblem["kind"];
  /** Why a table or a time is not available, in the kinds that say. */
  reason?: string;
  parties: PartyName[];
  fixes: PlanFix[];
}

export interface PlanParty extends PartyName {
  time: string;
  partySize: number;
  durationMinutes: number;
  tables: string[];
  moved: boolean;
  overbooking: { guests: number; ceiling: number } | null;
}

/** The answer of the check, with its parties and problems read by the names they go by. */
export interface PlanAnswer extends Omit<SeatingAnswer, "parties" | "problems"> {
  parties: PlanParty[];
  problems: PlanProblem[];
}

/** The answer of applying a plan: who changed, who was created and who was cancelled, each with its new version. */
export interface AppliedPlan {
  applied: true;
  changed: { id: string; version: number }[];
  created: { clientId: string; id: string; version: number }[];
  cancelled: { id: string; version: number }[];
}

export interface AvailabilityBody {
  availability: Record<string, AvailabilitySlot[]>;
}

export interface TableAvailabilityBody {
  tables: TableAvailability[];
}

export interface FloorBody {
  tables: FloorTable[];
  live: boolean;
}

export interface PacingBody {
  pacing: PacingService[];
}
