import type { StatusTransition } from "./reservation-types";

export const ACTIVE_STATUSES = ["booked", "seated"];
export const MODIFIABLE_STATUSES = [...ACTIVE_STATUSES, "attended"];
export const ALLOWED_TRANSITIONS: Record<StatusTransition, string[]> = {
  // Staff may correct an accidental status change. A completed/cancelled booking is not reopened.
  booked: ["seated", "attended", "no_show"],
  seated: ["booked", "attended"],
  attended: ["seated"],
  no_show: ["booked"],
};
