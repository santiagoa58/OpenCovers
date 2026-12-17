import type { FileUIPart } from "ai";
import type { GuestList } from "@/lib/guest-list";
import type { OnlineBooking, OnlineBookingSaved, OnlineBookingUpdate } from "@/lib/online-booking";
import type { PublicProfile } from "@/lib/public-profile";
import type { ReservationTraceDto } from "@/lib/reservation-trace";

export type Role ="read" | "write" | "admin";

export interface Venue {
  id: string;
  name: string;
  timezone: string;
  enabled: boolean;
  role: Role;
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export type AuditAction =
  | "invited"
  | "invite_revoked"
  | "redeemed"
  | "member_removed"
  | "role_changed"
  | "creator_transferred"
  | "guest_blocked"
  | "guest_unblocked";

export interface AuditEntry {
  id: string;
  action: AuditAction;
  actorUserId: string | null;
  targetUserId: string | null;
  invitationId: string | null;
  role: string | null;
  blocklistEntryId: string | null;
  occurredAt: string;
}

export interface AuditPage {
  entries: AuditEntry[];
  nextCursor: string | null;
}

export interface RemovedMember {
  member: { userId: string; role: Role };
  revoked: { keys: number; sessions: number; webhooksFlagged: number };
}

export type InvitationStatus = "pending" | "redeemed" | "revoked" | "expired";

export interface Invitation {
  id: string;
  role: Role;
  email: string | null;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  redeemedAt: string | null;
  revokedAt: string | null;
}

export interface InvitationCreated extends Invitation {
  token: string;
}

export interface Table {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
  posX: number;
  posY: number;
  rotation: number;
  /** An extra table: it is in the room only while a floor layout puts it out. */
  layoutOnly?: true;
}

/** What a floor layout changes of the normal floor plan (ADR-0032). */
export interface LayoutChanges {
  closed: string[];
  extra: string[];
  joins: { tables: string[]; seats: number }[];
  moved: { id: string; x: number; y: number; rotation: number }[];
}

export interface FloorLayout {
  id: string;
  name: string;
  changes: LayoutChanges;
}

export interface LayoutSchedule {
  id: string;
  layoutId: string;
  from: string | null;
  until: string | null;
  /** ISO weekdays. */
  days: number[];
  start: string | null;
  end: string | null;
}

export interface LayoutChoice {
  id: string;
  /** Null is the normal floor plan. */
  layoutId: string | null;
  /** Changes made just for that time. */
  changes: LayoutChanges | null;
  startsAt: string;
  endsAt: string | null;
  by: string;
  /** The day of the restaurant it begins in, and whether it lasts for exactly that day. */
  date: string;
  allDay: boolean;
}

export interface LayoutParty {
  id: string;
  time: string;
  guestName: string;
  partySize: number;
  tables: string[];
}

export interface Layouts {
  version: number;
  layouts: FloorLayout[];
  schedules: LayoutSchedule[];
  extraTables: Table[];
  choices: LayoutChoice[];
  /** The layout on at the moment asked about. */
  on: {
    layoutId: string | null;
    changes: LayoutChanges;
    changed: boolean;
    reason: "choice" | "schedule" | "normal";
    choiceId: string | null;
    scheduleId: string | null;
    until: string | null;
    /** The last day of the restaurant it is on. Null with `until`. */
    lastDate: string | null;
    by: string | null;
    otherwise: { layoutId: string | null; changed: boolean } | null;
  };
  needTable: { date: string; parties: LayoutParty[] }[];
  undo: { by: string } | null;
}

export interface LayoutsSave {
  expectedVersion: number;
  dryRun?: boolean;
  layouts: FloorLayout[];
  schedules: LayoutSchedule[];
  extraTables: Table[];
}

export type LayoutWhen = { now: true; until: string | null } | { date: string; start?: string; end?: string };

export interface LayoutChoose {
  expectedVersion: number;
  dryRun?: boolean;
  layoutId: string | null;
  changes?: LayoutChanges;
  extraTables?: Table[];
  when: LayoutWhen;
}

export interface Service {
  name: string;
  openStart: string;
  openEnd: string;
  /** ISO weekdays the service opens on, 1 Monday to 7 Sunday. */
  days: number[];
  minPartySize?: number | null;
  maxPartySize?: number | null;
}

export interface VenueConfig {
  enabled: boolean;
  noticeAddress: string;
  notificationsEnabled: boolean;
  resendConfigured: boolean;
  fromEmail: string;
  slotIntervalMinutes: number;
  leadTimeMinutes: number;
  lastSeatingOffsetMinutes: number;
  overbookingCeiling: number;
  /** Party-size turn time rules; one row means the same booking length for all parties. */
  turnTimes?: { upTo: number; minutes: number }[];
  maxAdvanceDays: number | null;
  maxActivePerGuestPerDay: number | null;
  blockedDates: { from: string; to: string }[];
}

export interface ApiKey {
  principal: string;
  role: Role;
  hash: string;
}

export interface WaitlistEntry {
  id: string;
  venueId: string;
  partySize: number;
  zone: string;
  guestName: string;
  guestContact: string;
  status: string;
  reservationId: string | null;
  createdAt: string;
  /** `widget` for a guest who joined online, with the date and the window of times they asked for (C76). */
  source?: string;
  date?: string | null;
  windowStart?: string | null;
  windowEnd?: string | null;
}

export interface TableAvailability {
  id: string;
  available: boolean;
  reservedBy?: string;
  reservedUntil?: string;
  /** The floor layout on at that time does not offer it. `until` is HH:MM, or null when nobody has said. */
  unavailable?: { reason: "closed" | "joined"; until: string | null };
  /** It is one table with others then: they are taken together. */
  joined?: TableJoin;
}

export interface TableJoin {
  tables: string[];
  seats: number;
}

export type FloorTableState = "free" | "reserved" | "seated";

export interface FloorTableParty {
  reservationId: string;
  partySize: number;
  guestName: string;
  /** Venue-local start of the party's table time, HH:MM. */
  time: string;
}

export interface FloorTable {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
  posX: number;
  posY: number;
  rotation: number;
  /** A party holds the table at this instant, arrived (`seated`) or not yet (`reserved`). */
  occupied: boolean;
  state?: FloorTableState;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  /** Venue-local start and end of the shown party's table time, HH:MM. */
  time?: string;
  until?: string;
  /** Live room only: the seated party has stayed past the end of its table time. */
  overdue?: boolean;
  /** The next party that holds this table later the same day, or is waiting for it now. */
  next?: FloorTableParty;
  /** The floor layout on at this moment closes it. */
  closed?: true;
  /** It is one table with others in that layout. */
  joined?: TableJoin;
  layoutOnly?: true;
}

export interface PacingSlot {
  time: string;
  capacity: number;
  covers: number;
}

export interface PacingService {
  service: string;
  slots: PacingSlot[];
}

export interface FloorItem {
  id: string;
  venueId: string;
  type: string;
  label: string;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotation: number;
}

export type Consent = "unknown" | "granted" | "denied";

export type Reconfirmation = "none" | "requested" | "confirmed" | "declined" | "no_answer";

export const COMMENTARY_MAX = 500;

export interface Reservation {
  id: string;
  venueId: string;
  date: string;
  time: string;
  service: string;
  partySize: number;
  status: string;
  /** Minutes currently allocated to this reservation, not necessarily the venue default. */
  durationMinutes?: number;
  version: number;
  bookedVia: string;
  guest: {
    name?: string;
    contact?: string;
    consent?: Consent;
  };
  rating?: number | null;
  commentary?: string;
  reconfirmation?: Reconfirmation;
  reconfirmationRecordedAt?: string | null;
  zone?: string;
  tables?: string[];
  joined?: Joined;
}

/** The parties a seating plan joined into one reservation, kept so the plan can take it apart again (ADR-0035). */
export interface Joined {
  members: { name: string; contact?: string; partySize: number; commentary?: string; durationMinutes?: number }[];
  byHand?: true;
}

/** Who gets a table when not everyone fits. */
export type SeatFirst = "biggest_groups" | "most_guests" | "most_parties";

/** A party of a seating plan: a reservation, or one the plan adds under an id of its own. */
export type PlanPartyRef = { id: string } | { clientId: string };

export interface PlanFields {
  tables?: string[];
  partySize?: number;
  time?: string;
  durationMinutes?: number;
  /** The area the party asks for from now on; `""` for none. */
  zone?: string;
}

/** The person's seating instructions for the day (ADR-0035). The engine keeps none: each question carries them. */
export interface PlanRules {
  shareUpTo?: number | "any";
  shareSets?: PlanPartyRef[][];
  keepApart?: [PlanPartyRef, PlanPartyRef][];
  firstFrom?: number;
  /** Which other arrival times the ways out may offer: `later` only times after the party's own. */
  otherTimes?: "any" | "later";
}

/** Why the engine left a party without a table. */
export type LeftOutReason = "too_large" | "kept_apart" | "full";

/** A question to the engine about a plan (C83). It changes nothing. */
export interface PlanCheck {
  date: string;
  mode: "check" | "suggest";
  seatFirst: SeatFirst;
  rules?: PlanRules;
  parties: (({ id: string; expectedVersion: number } | { clientId: string; time: string; partySize: number }) &
    PlanFields & { pinned?: boolean; ownTable?: boolean })[];
  cancel?: { id: string; expectedVersion: number }[];
}

export interface PlanFix {
  kind: "table" | "join" | "move" | "stay" | "time";
  edits: (PlanPartyRef & Omit<PlanFields, "partySize">)[];
}

export type PlanProblem = { parties: PlanPartyRef[]; fixes: PlanFix[] } & (
  | { kind: "no_table" | "reservation_changed" }
  | { kind: "not_enough_seats"; time: string; guests: number; seats: number }
  | {
      kind: "table_clash" | "table_held";
      tables: string[];
      from: string;
      to: string;
    }
  | { kind: "table_too_small"; tables: string[]; seats: number; guests: number }
  | { kind: "table_removed"; tables: string[] }
  | { kind: "table_unavailable"; tables: string[]; reason: "closed" | "joined"; with?: string[]; until: string | null }
  | { kind: "not_bookable"; reason: ExplainReason }
);

export interface PlanAnswer {
  parties: (PlanPartyRef & {
    time: string;
    partySize: number;
    durationMinutes: number;
    tables: string[];
    moved: boolean;
    /** In a suggestion: it sits with other parties of the plan that come at the same time, to be joined into one party (ADR-0035). */
    joined?: boolean;
    /** It has no table, and that is within the guests the venue takes without one. */
    overbooking: { guests: number; ceiling: number } | null;
  })[];
  problems: PlanProblem[];
  summary: {
    parties: number;
    guests: number;
    busiest: { time: string; guests: number; seats: number } | null;
  };
  suggestion: {
    /** Offered, never applied: one shorter visit for the parties the plan adds that seats more of them. */
    shorterVisits?: { minutes: number; shortened: number; unseated: number } | null;
    /** What the instructions did: the parties it seats together and the tables they get. */
    sharing?: { parties: number; guests: number; tables: string[] } | null;
    /** Who is still without a table, and why. */
    leftOut?: (PlanPartyRef & { reason: LeftOutReason })[];
    /** Offered, never applied: let parties of at most `upTo` guests share, with what that would do. */
    shareOption?: { upTo: number; parties: number; guests: number; tables: number; unseated: number } | null;
  } | null;
}

/** A whole plan to make real, or none of it (C84). */
export interface PlanApply {
  date: string;
  changes: ({ id: string; expectedVersion: number } & PlanFields)[];
  create: {
    clientId: string;
    time: string;
    partySize: number;
    durationMinutes?: number;
    tables: string[];
    guest?: { name?: string; contact?: string };
    commentary?: string;
    joined?: Joined;
  }[];
  cancel: { id: string; expectedVersion: number; replaced?: true }[];
}

export interface PlanApplied {
  applied: true;
  changed: { id: string; version: number }[];
  created: { id: string; clientId: string; version: number }[];
  cancelled: { id: string; version: number }[];
}

export interface AvailabilitySlot {
  time: string;
  available: boolean;
  type: string;
}

export type Availability = Record<string, AvailabilitySlot[]>;

export interface ExplainReason {
  code: string;
  /** Human-readable server text; it may change, so show it as is. */
  message: string;
  details: Record<string, unknown>;
}

export interface ExplainResponse {
  date: string;
  time: string;
  partySize: number;
  zone?: string;
  available: boolean;
  reasons: ExplainReason[];
  /** Up to 3 free times on the same date, nearest first. */
  nearest: string[];
}

export interface CreateReservationBody {
  date: string;
  time: string;
  partySize: number;
  /** Left out, the engine picks the tables that fit. */
  tables?: string[];
  guest?: {
    name?: string;
    contact?: string;
  };
  commentary?: string;
}

export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    /** What a few refusals add to the code, such as how many reservations still hold a table. */
    public details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> { // i18n-ok
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string; details?: unknown } | null;
    const details = typeof body?.details === "object" && body.details !== null ? (body.details as Record<string, unknown>) : undefined;
    throw new ApiError(body?.code ?? "error", res.status, details);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listVenues: () => request<{ venues: Venue[] }>("/v1/venues"),

  createVenue: (body: { name: string; timezone?: string; locale?: string }) =>
    request<{ venue: { id: string; name: string } }>("/v1/venues", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listTables: (venueId: string) =>
    request<{ tables: Table[] }>(`/v1/venues/${venueId}/tables`),

  getLayouts: (venueId: string, at?: { date: string; time: string }) =>
    request<Layouts>(`/v1/venues/${venueId}/layouts${at ? `?date=${at.date}&time=${at.time}` : ""}`),

  saveLayouts: (venueId: string, body: LayoutsSave) =>
    request<Layouts>(`/v1/venues/${venueId}/layouts`, { method: "PUT", body: JSON.stringify(body) }),

  chooseLayout: (venueId: string, body: LayoutChoose) =>
    request<Layouts>(`/v1/venues/${venueId}/layouts/choices`, { method: "POST", body: JSON.stringify(body) }),

  dropLayoutChoice: (venueId: string, choiceId: string, expectedVersion: number) =>
    request<Layouts>(`/v1/venues/${venueId}/layouts/choices/${choiceId}`, { method: "DELETE", body: JSON.stringify({ expectedVersion }) }),

  undoLayouts: (venueId: string, expectedVersion: number) =>
    request<Layouts>(`/v1/venues/${venueId}/layouts/undo`, { method: "POST", body: JSON.stringify({ expectedVersion }) }),

  getFloorPlan: (venueId: string, date?: string, time?: string) =>
    request<{ tables: FloorTable[]; live?: boolean }>(
      `/v1/venues/${venueId}/floor${
        date && time ? `?date=${date}&time=${time}` : ""
      }`,
    ),

  /** `except`: a reservation whose own tables are left out of what is held, for moving it. */
  getTableAvailability: (venueId: string, date: string, time: string, partySize: number, except?: string) =>
    request<{ tables: TableAvailability[] }>(
      `/v1/venues/${venueId}/tables/availability?date=${encodeURIComponent(date)}&time=${encodeURIComponent(time)}&partySize=${partySize}${except ? `&except=${encodeURIComponent(except)}` : ""}`,
    ),

  getPacing: (venueId: string, date: string) =>
    request<{ pacing: PacingService[] }>(
      `/v1/venues/${venueId}/pacing?date=${date}`,
    ),

  upsertTable: (venueId: string, body: { id: string; name: string; seats: number; zone?: string; shape?: string }) =>
    request<{ tables: Table[] }>(`/v1/venues/${venueId}/tables`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteTable: (venueId: string, tableId: string) =>
    request<{ tables: Table[] }>(
      `/v1/venues/${venueId}/tables/${encodeURIComponent(tableId)}`,
      { method: "DELETE" },
    ),

  updateTableLayout: (
    venueId: string,
    tableId: string,
    body: { x?: number; y?: number; rotation?: number },
  ) =>
    request<{ tables: Table[] }>(
      `/v1/venues/${venueId}/tables/${encodeURIComponent(tableId)}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),

  listFloorItems: (venueId: string) =>
    request<{ items: FloorItem[] }>(`/v1/venues/${venueId}/floor-items`),

  addFloorItem: (
    venueId: string,
    body: { type: string; label?: string; width?: number; height?: number },
  ) =>
    request<{ items: FloorItem[] }>(`/v1/venues/${venueId}/floor-items`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteFloorItem: (venueId: string, itemId: string) =>
    request<{ items: FloorItem[] }>(
      `/v1/venues/${venueId}/floor-items/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    ),

  updateFloorItemLayout: (
    venueId: string,
    itemId: string,
    body: { x?: number; y?: number; rotation?: number; width?: number; height?: number },
  ) =>
    request<{ items: FloorItem[] }>(
      `/v1/venues/${venueId}/floor-items/${encodeURIComponent(itemId)}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),

  listServices: (venueId: string) =>
    request<{ services: Service[] }>(`/v1/venues/${venueId}/services`),

  upsertService: (
    venueId: string,
    body: { name: string; openStart: string; openEnd: string; days?: number[]; minPartySize?: number | null; maxPartySize?: number | null },
  ) =>
    request<{ services: Service[] }>(`/v1/venues/${venueId}/services`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  deleteService: (venueId: string, name: string) =>
    request<{ services: Service[] }>(
      `/v1/venues/${venueId}/services/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),

  getConfig: (venueId: string) =>
    request<VenueConfig>(`/v1/venues/${venueId}/config`),

  setConfig: (
    venueId: string,
    body: {
      enabled?: boolean;
      noticeAddress?: string;
      notificationsEnabled?: boolean;
      resendApiKey?: string;
      fromEmail?: string;
      slotIntervalMinutes?: number;
      leadTimeMinutes?: number;
      lastSeatingOffsetMinutes?: number;
      overbookingCeiling?: number;
      turnTimes?: { upTo: number; minutes: number }[];
      maxAdvanceDays?: number | null;
      maxActivePerGuestPerDay?: number | null;
      blockedDates?: { from: string; to: string }[];
    },
  ) =>
    request<VenueConfig>(`/v1/venues/${venueId}/config`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  getPublicProfile: (venueId: string) =>
    request<PublicProfile>(`/v1/venues/${venueId}/public-profile`),

  setPublicProfile: (venueId: string, body: Partial<PublicProfile>) =>
    request<PublicProfile>(`/v1/venues/${venueId}/public-profile`, {
      method: "PUT",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  getOnlineBooking: (venueId: string) =>
    request<OnlineBooking>(`/v1/venues/${venueId}/online-booking`),

  setOnlineBooking: (venueId: string, body: OnlineBookingUpdate) =>
    request<OnlineBookingSaved>(`/v1/venues/${venueId}/online-booking`, {
      method: "PUT",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  rotateBookingKey: (venueId: string) =>
    request<OnlineBooking>(`/v1/venues/${venueId}/online-booking/rotate-key`, {
      method: "POST",
    }),

  listVenueKeys: (venueId: string) =>
    request<{ keys: ApiKey[] }>(`/v1/venues/${venueId}/keys`),

  createVenueKey: (
    venueId: string,
    body: { key: string; principal: string; role: "read" | "write" },
  ) =>
    request<{ keys: ApiKey[] }>(`/v1/venues/${venueId}/keys`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  revokeVenueKey: (venueId: string, hash: string) =>
    request<{ keys: ApiKey[] }>(`/v1/venues/${venueId}/keys`, {
      method: "DELETE",
      body: JSON.stringify({ hash }),
    }),

  listMembers: (venueId: string) =>
    request<{ members: Member[] }>(`/v1/venues/${venueId}/members`),

  removeMember: (venueId: string, userId: string, opts: { keepalive?: boolean } = {}) =>
    request<RemovedMember>(
      `/v1/venues/${venueId}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE", keepalive: opts.keepalive },
    ),

  changeMemberRole: (venueId: string, userId: string, role: Role) =>
    request<{ member: { userId: string; role: Role } }>(
      `/v1/venues/${venueId}/members/${encodeURIComponent(userId)}`,
      { method: "PATCH", body: JSON.stringify({ role }) },
    ),

  getAccount: () => request<{ account: { userId: string; isCreator: boolean } }>("/v1/account"),

  transferCreator: (userId: string) =>
    request<{ creator: { userId: string } }>("/v1/account/transfer-creator", {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),

  listAudit: (venueId: string, cursor?: string | null) => {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return request<AuditPage>(`/v1/venues/${venueId}/audit${qs}`);
  },

  listInvitations: (venueId: string) =>
    request<{ invitations: Invitation[] }>(`/v1/venues/${venueId}/invitations`),

  createInvitation: (
    venueId: string,
    body: { role: Role; email?: string; expiresInHours?: number },
  ) =>
    request<{ invitation: InvitationCreated }>(`/v1/venues/${venueId}/invitations`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  revokeInvitation: (venueId: string, invitationId: string) =>
    request<{ invitation: Invitation }>(
      `/v1/venues/${venueId}/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" },
    ),

  redeemInvitation: (token: string) =>
    request<{ membership: { venueId: string; role: Role } }>("/v1/invitations/redeem", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  /** Whether an invitation link still works. It names no venue or role, and spends no invitation. */
  checkInvitation: (token: string) =>
    request<{ valid: boolean }>("/v1/invitations/check", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),

  agenda: (venueId: string, date: string) =>
    request<{ reservations: Reservation[] }>(
      `/v1/venues/${venueId}/agenda?date=${date}`,
    ),

  searchReservations: (venueId: string, dateStart: string, dateEnd: string) =>
    request<{ reservations: Reservation[] }>(
      `/v1/venues/${venueId}/reservations/search?dateStart=${dateStart}&dateEnd=${dateEnd}`,
    ),

  getReservation: (venueId: string, id: string) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations/${id}`),

  reservationTrace: (venueId: string, id: string) =>
    request<ReservationTraceDto>(`/v1/venues/${venueId}/reservations/${id}/trace`),

  availability: (venueId: string, date: string, partySize: number) =>
    request<{ availability: Availability }>(
      `/v1/venues/${venueId}/availability?date=${date}&partySize=${partySize}`,
    ),

  explainAvailability: (venueId: string, date: string, time: string, partySize: number) =>
    request<ExplainResponse>(
      `/v1/venues/${venueId}/availability/explain?date=${date}&time=${time}&partySize=${partySize}`,
    ),

  createReservation: (venueId: string, body: CreateReservationBody) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  checkSeatingPlan: (venueId: string, body: PlanCheck, signal?: AbortSignal) =>
    request<PlanAnswer>(`/v1/venues/${venueId}/seating-plan/check`, {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  applySeatingPlan: (venueId: string, body: PlanApply, key: string) =>
    request<PlanApplied>(`/v1/venues/${venueId}/seating-plan`, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify(body),
    }),

  /** What the assistant's model reads in a photo, a file or a text. It writes nothing. */
  readGuestList: (venueId: string, body: { model?: string; files: FileUIPart[] }, signal?: AbortSignal) =>
    request<GuestList>(`/v1/venues/${venueId}/assistant/guest-list`, {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  modifyReservation: (
    venueId: string,
    id: string,
    body: {
      date?: string;
      time?: string;
      partySize?: number;
      tables?: string[];
      guest?: { name?: string; consent?: Consent };
      rating?: number | null;
      commentary?: string;
    },
  ) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations/${id}/modify`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  // `keepalive` lets the request outlive the page: a cancel that waited for Undo is sent as the page goes away.
  cancelReservation: (venueId: string, id: string, opts: { keepalive?: boolean } = {}) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations/${id}/cancel`, {
      method: "POST",
      keepalive: opts.keepalive,
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),

  /** Deletes a cancelled or no-show reservation for good. Admin only (ADR-0037). */
  deleteReservation: (venueId: string, id: string, opts: { keepalive?: boolean } = {}) =>
    request<{ id: string; version: number }>(`/v1/venues/${venueId}/reservations/${id}`, {
      method: "DELETE",
      keepalive: opts.keepalive,
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),

  setStatus: (venueId: string, id: string, status: string) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations/${id}/status`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ status }),
    }),

  walkIn: (
    venueId: string,
    body: {
      partySize: number;
      tables?: string[];
      zone?: string;
      guest?: { name?: string; contact?: string; consent?: Consent };
    },
  ) =>
    request<Reservation>(`/v1/venues/${venueId}/reservations/walk-in`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  listWaitlist: (venueId: string, date?: string) =>
    request<{ entries: WaitlistEntry[] }>(`/v1/venues/${venueId}/waitlist${date ? `?date=${encodeURIComponent(date)}` : ""}`),

  addWaitlist: (
    venueId: string,
    body: { partySize: number; zone?: string; guest?: { name?: string; contact?: string } },
  ) =>
    request<{ entries: WaitlistEntry[] }>(`/v1/venues/${venueId}/waitlist`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    }),

  seatWaitlist: (venueId: string, id: string) =>
    request<Reservation>(`/v1/venues/${venueId}/waitlist/${id}/seat`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),

  cancelWaitlist: (venueId: string, id: string, opts: { keepalive?: boolean } = {}) =>
    request<{ entries: WaitlistEntry[] }>(`/v1/venues/${venueId}/waitlist/${id}/cancel`, {
      method: "POST",
      keepalive: opts.keepalive,
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),

  /** Takes a seat back: the walk-in is cancelled and the entry waits again, in its place in the queue (C80). */
  unseatWaitlist: (venueId: string, id: string) =>
    request<{ entries: WaitlistEntry[] }>(`/v1/venues/${venueId}/waitlist/${id}/unseat`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),
};
