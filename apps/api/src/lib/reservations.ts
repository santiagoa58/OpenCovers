// The booking engine's public face. Each part lives in its own module; this one keeps the names importers use.
export { explainSlot, getAvailability } from "./availability";
export { getEvents, getEventsWatermark, pruneEvents } from "./event-feed";
export { type FloorTable, type FloorTableParty, type FloorTableState, getFloorPlan } from "./floor-plan";
export { getPacing, type PacingService, type PacingSlot } from "./pacing";
export {
  type PublicDayStatus,
  publicDays,
  type PublicEmptyReason,
  type PublicSlot,
  type PublicSlotOptions,
  publicTimes,
} from "./public-availability";
export { applyChannel, PUBLIC_DEFAULT_MAX_ADVANCE_DAYS } from "./reservation-channel";
export { claimGuest, createReservation, insertReservation, walkIn } from "./reservation-create";
export { deleteReservation } from "./reservation-delete";
export { isExclusionViolation, ReservationError } from "./reservation-errors";
export { modifyReservation } from "./reservation-modify";
export { getReservation, listByDate, listByPrincipal, searchReservations } from "./reservation-reads";
export { serviceReasons, TIME, timeReasons } from "./reservation-rules";
export { cancelReservation, setStatus } from "./reservation-status";
export { ACTIVE_STATUSES } from "./reservation-statuses";
export { hasOverbookRoom } from "./reservation-tables";
export type {
  AvailabilitySlot,
  CancelResult,
  Channel,
  ChannelVenue,
  CreateReservationInput,
  Db,
  Event,
  Explanation,
  ModifyReservationInput,
  OnlineRules,
  Reason,
  Reservation,
  SelfServiceWrite,
  SlotRequest,
  StatusTransition,
  WalkInInput,
  WriteErrorCode,
  WriteResult,
} from "./reservation-types";
export { sha256Hex } from "./sha256";
export { getTableAvailability, type TableAvailability } from "./table-availability";
