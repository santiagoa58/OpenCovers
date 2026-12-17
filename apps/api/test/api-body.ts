import type { toApi } from "../src/http/reservation-view";
import type { listVenueKeys } from "../src/lib/api-keys";
import type { listServices, listTables } from "../src/lib/catalog";
import type { errorBody } from "../src/lib/errors";
import type { getEvents } from "../src/lib/event-feed";
import type { FloorTable } from "../src/lib/floor-plan";
import type { GuestDetail, GuestSummary } from "../src/lib/guests";
import type { InvitationView } from "../src/lib/invitations";
import type { RemoveResult } from "../src/lib/members";
import type { listVenuesForUser } from "../src/lib/memberships";
import type { MembershipAuditView } from "../src/lib/membership-audit";
import type { PacingService } from "../src/lib/pacing";
import type { publicTimes, publicDays } from "../src/lib/public-availability";
import type { guestView, publicConfig } from "../src/lib/public-booking";
import type { waitlistGuestView } from "../src/lib/public-waitlist";
import type { AvailabilitySlot } from "../src/lib/reservation-types";
import type { FixEdit, FixKind } from "../src/lib/seating-fixes";
import type { TableAvailability } from "../src/lib/table-availability";
import type { listWaitlist } from "../src/lib/waitlist";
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
  joined: boolean;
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

/** The lists of reservations of the staff API: all, search and agenda. */
export interface ReservationListBody {
  reservations: ReservationBody[];
}

/** The event feed as the API sends it: the ids are strings. */
export interface EventFeedBody {
  events: (Omit<Awaited<ReturnType<typeof getEvents>>[number], "id"> & { id: string })[];
  nextCursor: string;
}

/** One guest of the venue with its visits, as the guest read sends it. */
export type GuestDetailBody = GuestDetail;

/** A page of the guest list. */
export interface GuestListBody {
  guests: GuestSummary[];
  nextCursor: string | null;
}

/** The public booking form's config, as `GET /v1/public/:bookingKey` answers it. */
export type PublicConfigBody = Awaited<ReturnType<typeof publicConfig>>;

/** What a guest sees of one reservation: the answer of the self-service routes. */
export type GuestViewBody = NonNullable<Awaited<ReturnType<typeof guestView>>>;

/** What a guest sees of one waitlist entry. */
export type WaitlistGuestViewBody = NonNullable<Awaited<ReturnType<typeof waitlistGuestView>>>;

/** The answer of a public create: the reservation as the guest sees it, and the new self-service link. */
export interface PublicCreatedBody {
  reservation: GuestViewBody;
  selfServiceToken: string | null;
}

/** The answer of a public waitlist join: the entry as the guest sees it, and its token. */
export interface PublicWaitlistJoinedBody {
  entry: WaitlistGuestViewBody;
  waitlistToken: string | null;
}

/** The answer of the public availability route; `slots` is there only for a venue with zones or service names. */
export type PublicTimesBody = Awaited<ReturnType<typeof publicTimes>> & { date: string; partySize: number };

/** The answer of the public days route. */
export interface PublicDaysBody {
  from: string;
  partySize: number;
  days: Awaited<ReturnType<typeof publicDays>>;
}

/** The answer of creating a venue from a session. */
export interface VenueCreatedBody {
  venue: { id: string; name: string };
}

/** The venues of the signed-in user, each with its role. */
export interface VenueListBody {
  venues: Awaited<ReturnType<typeof listVenuesForUser>>;
}

/** The agent keys of a venue, as the key routes answer after each change. */
export interface VenueKeysBody {
  keys: Awaited<ReturnType<typeof listVenueKeys>>;
}

/** What signing up answers, as far as the tests read it: the account that was made. */
export interface SignUpAnswerBody {
  user: { id: string };
}

/** A new invitation, with the token it is redeemed by, which no other answer carries. */
export interface InvitationCreatedBody {
  invitation: InvitationView & { token: string };
}

export interface InvitationListBody {
  invitations: InvitationView[];
}

export interface InvitationRevokedBody {
  invitation: InvitationView;
}

/** What removing a member answers: who went and what went with them. */
export type MemberRemovedBody = Pick<Extract<RemoveResult, { ok: true }>, "member" | "revoked">;

/** A page of the membership audit, with the cursor of the next page or null on the last. */
export interface MembershipAuditPageBody {
  entries: MembershipAuditView[];
  nextCursor: string | null;
}

/** The waiting list of a venue, as the staff waitlist routes answer it. */
export interface WaitlistListBody {
  entries: Awaited<ReturnType<typeof listWaitlist>>;
}

/** The tables of a venue, as the room routes answer. */
export interface TableListBody {
  tables: Awaited<ReturnType<typeof listTables>>;
}

/** The opening hours of a venue, as the room routes answer. */
export interface ServiceListBody {
  services: Awaited<ReturnType<typeof listServices>>;
}

/** A new self-service link for a reservation, as staff ask for it. */
export interface SelfServiceLinkBody {
  selfServiceToken: string;
  linkExpiresAt: string;
}
