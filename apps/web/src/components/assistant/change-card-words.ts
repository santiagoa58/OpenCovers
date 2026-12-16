import type { ComponentType } from "react";
import {
  ArmchairIcon,
  ArrowRightLeftIcon,
  BanIcon,
  CalendarPlusIcon,
  CheckCheckIcon,
  ClockIcon,
  GlobeIcon,
  Grid2x2CheckIcon,
  Grid2x2PlusIcon,
  ListPlusIcon,
  ListXIcon,
  PencilLineIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  StoreIcon,
  Trash2Icon,
  Undo2Icon,
  UserCogIcon,
  UserMinusIcon,
  UserPlusIcon,
  UserXIcon,
  UtensilsIcon,
} from "lucide-react";
import type { MessageKey } from "@/i18n";
import type { ChangeKind } from "./changes";

export const KIND_ICON: Record<ChangeKind, ComponentType<{ className?: string }>> = {
  modify: PencilLineIcon,
  move: ArrowRightLeftIcon,
  seat: ArmchairIcon,
  finish: CheckCheckIcon,
  noShow: UserXIcon,
  rebook: RotateCcwIcon,
  cancel: BanIcon,
  create: CalendarPlusIcon,
  walkIn: UserPlusIcon,
  waitlistAdd: ListPlusIcon,
  waitlistSeat: ArmchairIcon,
  waitlistRemove: ListXIcon,
  cancelMany: BanIcon,
  seatMany: ArmchairIcon,
  finishMany: CheckCheckIcon,
  noShowMany: UserXIcon,
  rebookMany: RotateCcwIcon,
  hoursSave: ClockIcon,
  hoursRemove: Trash2Icon,
  tableSave: UtensilsIcon,
  tablesAdd: UtensilsIcon,
  tableRemove: Trash2Icon,
  bookingRules: SlidersHorizontalIcon,
  onlineBooking: GlobeIcon,
  publicProfile: StoreIcon,
  memberRole: UserCogIcon,
  memberRemove: UserMinusIcon,
  layoutUse: Grid2x2CheckIcon,
  layoutNew: Grid2x2PlusIcon,
  layoutSave: PencilLineIcon,
  layoutRemove: Trash2Icon,
  layoutEnd: Undo2Icon,
  layoutDrop: Undo2Icon,
  layoutUndo: Undo2Icon,
  unknown: PencilLineIcon,
};

/** What an applied change says of itself. The kinds that name a table or a time are worded in `Outcome`. */
export const DONE: Partial<Record<ChangeKind, MessageKey>> = {
  seat: "assistant.done.seated",
  finish: "assistant.done.finished",
  noShow: "assistant.done.noShow",
  rebook: "assistant.done.rebooked",
  cancel: "assistant.done.cancelled",
  waitlistAdd: "assistant.done.waitlistAdded",
  waitlistRemove: "waitlist.removed",
  cancelMany: "assistant.done.cancelledMany",
  seatMany: "assistant.done.seatedMany",
  finishMany: "assistant.done.finishedMany",
  noShowMany: "assistant.done.noShowMany",
  rebookMany: "assistant.done.rebookedMany",
  hoursRemove: "assistant.done.hoursRemoved",
  tableRemove: "assistant.done.tableRemoved",
  bookingRules: "setup.venue.saved",
  onlineBooking: "onlinebooking.saved",
  publicProfile: "publicprofile.saved",
  memberRole: "assistant.done.roleChanged",
  memberRemove: "team.removal.simple",
};

/** Why a change that is applied cannot be taken back, and the way round. */
export const FINAL_NOTE: Partial<Record<ChangeKind, MessageKey>> = {
  cancel: "assistant.card.cancelFinal",
  cancelMany: "assistant.card.cancelManyFinal",
  waitlistRemove: "assistant.card.waitlistRemoveFinal",
  memberRemove: "assistant.card.memberRemoveFinal",
};

/** The answers of the assistant's own tools that are not codes of the API. */
export const REFUSED: Record<string, MessageKey> = {
  opening_hours_need_both_times: "assistant.refused.bothTimes",
  table_not_found: "assistant.refused.tableNotFound",
  table_name_taken: "assistant.refused.tableNameTaken",
  extra_table_of_a_layout: "assistant.refused.extraTable",
};
