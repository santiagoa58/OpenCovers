import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Joined } from "./joined";
import type * as schema from "../db/schema";
import type { reservations, services, venues } from "../db/schema";
import type { Consent } from "./consent";
import type { Origin } from "./origin";
import type { Rating } from "./rating";
import type { Reconfirmation } from "./reconfirmation";

export type Db = NodePgDatabase<typeof schema>;
export type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type VenueRow = typeof venues.$inferSelect;
export type ServiceRow = typeof services.$inferSelect;
export type ReservationRow = typeof reservations.$inferSelect;

export interface CreateReservationInput {
  date: string;
  time: string;
  durationMinutes?: number;
  partySize: number;
  tableIds?: string[];
  zone?: string;
  initialStatus?: "booked" | "seated";
  guestName?: string;
  guestContact?: string;
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  joined?: Joined;
  reconfirmation?: Reconfirmation;
  bookedVia?: string;
  basis?: string;
  ownerPrincipal?: string;
  /** ADR-0024: set by the public create only. Stored once. */
  guestLocale?: string | null;
  channel?: Channel;
  origin?: Origin | null;
}

/** The online limits of ADR-0017 that tighten a venue's own rules for the public channel. */
export interface OnlineRules {
  services: string[] | null;
  weekdays: number[] | null;
  minPartySize: number;
  maxPartySize: number;
  leadTimeMinutes: number;
  maxAdvanceDays: number | null;
  maxOpenBookingsPerContact: number | null;
}

/** A venue as a channel sees it. `refusePast` is set for the public channel: it never takes a start earlier than now. */
export type ChannelVenue = VenueRow & { refusePast?: boolean };

export type Channel = { kind: "staff" } | { kind: "public"; rules: OnlineRules };

export interface WalkInInput {
  date?: string;
  time?: string;
  partySize: number;
  tableIds?: string[];
  zone?: string;
  guestName?: string;
  guestContact?: string;
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  bookedVia?: string;
  basis?: string;
  ownerPrincipal?: string;
  origin?: Origin | null;
}

export interface ModifyReservationInput {
  date?: string;
  time?: string;
  guestName?: string;
  partySize?: number;
  tableIds?: string[];
  consent?: Consent;
  rating?: Rating | null;
  commentary?: string;
  reconfirmation?: Reconfirmation;
  selfService?: SelfServiceWrite & { version: number; rules: OnlineRules };
  origin?: Origin | null;
}

/** A guest write through a self-service link (ADR-0017). The checks run inside the write transaction. */
export interface SelfServiceWrite {
  linkId: string;
  cutoffMinutes: number;
}

export interface Reservation {
  id: string;
  date: string;
  time: string;
  service: string;
  zone: string;
  partySize: number;
  status: string;
  /** Actual stored table allocation, which can differ from the venue's new default. */
  durationMinutes: number;
  version: number;
  bookedVia: string;
  basis: string;
  ownerPrincipal: string;
  guestName: string;
  guestContact: string;
  guestId: string | null;
  consent: Consent;
  consentRecordedAt: string | null;
  rating: Rating | null;
  ratingRecordedAt: string | null;
  commentary: string;
  reconfirmation: Reconfirmation;
  reconfirmationRecordedAt: string | null;
  guestLocale: string | null;
  joined: Joined | null;
  createdAt: string;
  tableIds: string[];
}

export interface Event {
  id: number;
  type: string;
  reservationId: string;
  version: number;
  tombstoneHash?: string;
  occurredAt: string;
}

export interface AvailabilitySlot {
  time: string;
  available: boolean;
  type: string;
}

export type Reason =
  | {
      code: "outside_hours";
      message: string;
      details: { rule: "hours"; services: { name: string; openStart: string; openEnd: string }[] };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "weekday";
        date: string;
        weekday: number;
        services: { name: string; openStart: string; openEnd: string; days: number[] }[];
      };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "slot_grid";
        service: string;
        openStart: string;
        openEnd: string;
        slotIntervalMinutes: number;
        previous: string;
        next: string | null;
      };
    }
  | {
      code: "outside_hours";
      message: string;
      details: {
        rule: "last_seating";
        service: string;
        openEnd: string;
        lastSeatingOffsetMinutes: number;
        lastSeating: string;
      };
    }
  | {
      code: "lead_time_violation";
      message: string;
      details: { leadTimeMinutes: number; earliest: { date: string; time: string } };
    }
  | {
      code: "beyond_booking_horizon";
      message: string;
      details: { maxAdvanceDays: number; latest: string };
    }
  | {
      code: "date_blocked";
      message: string;
      details: { from: string; to: string };
    }
  | {
      code: "party_size_too_small";
      message: string;
      details: { rule: "service_limit"; service: string; partySize: number; minPartySize: number };
    }
  | {
      code: "party_size_too_large";
      message: string;
      details: { rule: "service_limit"; service: string; partySize: number; maxPartySize: number };
    }
  | {
      code: "party_size_too_large";
      message: string;
      details: { partySize: number; largestParty: number; zone?: string };
    }
  | {
      code: "no_suitable_table";
      message: string;
      details: {
        partySize: number;
        tablesFree: number;
        tablesTotal: number;
        seatsFree: number;
        largestFreeTable: number;
        zone?: string;
        /** For a member, who is asked before tables are joined: free tables of one area that stand together and seat the party (ADR-0035). */
        joinable?: string[];
      };
    };

export interface Explanation {
  date: string;
  time: string;
  partySize: number;
  zone?: string;
  available: boolean;
  reasons: Reason[];
  nearest: string[];
}

export type StatusTransition = "booked" | "seated" | "attended" | "no_show";

export type WriteErrorCode =
  | "slot_taken"
  | "invalid_transition"
  | "reservation_not_found"
  | "already_cancelled"
  | "invalid_request"
  | "party_size_too_large"
  | "party_size_too_small"
  | "no_suitable_table"
  | "table_required"
  | "table_unavailable"
  | "outside_hours"
  | "lead_time_violation"
  | "beyond_booking_horizon"
  | "date_blocked"
  | "guest_booking_limit"
  | "online_booking_limit"
  | "booking_declined"
  | "venue_not_found"
  | "venue_not_enabled"
  | "self_service_link_invalid"
  | "self_service_closed"
  | "reservation_changed"
  | "too_early";

/** `selfServiceToken` is set only by a public create: the new link, or null on a repeat for a booking no longer `booked`. */
export type WriteResult =
  | {
      ok: true;
      id: string;
      version: number;
      selfServiceToken?: string | null;
      /** Set by a modify: the date, time or party size is different now, which is what a guest is told about (C85). */
      guestDetailsChanged?: boolean;
    }
  /** `details` says which tables the layout on at that time does not offer, with `table_unavailable`. */
  | { ok: false; code: WriteErrorCode; details?: Record<string, unknown> };

export type CancelResult =
  | { ok: true; hash: string }
  | {
      ok: false;
      code:
        | "reservation_not_found"
        | "already_cancelled"
        | "invalid_request"
        | "venue_not_found"
        | "self_service_link_invalid"
        | "self_service_closed";
    };

export interface SlotRequest {
  date: string;
  time: string;
  partySize: number;
  zone: string;
  walkIn: boolean;
  durationMinutes?: number;
}
