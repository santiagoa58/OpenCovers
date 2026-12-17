import { changeAppTool, describeAppTool, readAppTool } from "./app-tools";
import { LAYOUT_WRITE_TOOLS } from "./layout-inputs";
import type { LayoutProposals } from "./layout-proposals";
import { layoutTools } from "./layout-tools";
import { APP_TOOLS, openScreen, planTools } from "./plan-tools";
import {
  addToWaitlistTool,
  removeFromWaitlistTool,
  seatFromWaitlistTool,
} from "./waitlist-tools";
import {
  explainTimeTool,
  findFreeTablesTool,
  findReservationsTool,
  getAvailableTimesTool,
  getFloorStatusTool,
  getReservationTool,
  listServicesTool,
  listTablesTool,
  listWaitlistTool,
} from "./read-tools";
import {
  addWalkInTool,
  cancelReservationTool,
  changeManyReservationsTool,
  createReservationTool,
  modifyReservationTool,
  setReservationStatusTool,
} from "./reservation-tools";
import { checkDayTool, reservationChanges, type ReservationChanges } from "./reservation-change-tool";
import { setupTools } from "./setup-tools";
import { createToolEnv } from "./tool-env";
import type { VenueApi } from "./venue-api";

export interface ToolsContext {
  api: VenueApi;
  /** Today's date in the venue's time zone. */
  today: string;
  /** The venue's time zone: the day a reservation was made is told in it. */
  timezone?: string;
  layouts: LayoutProposals;
  /** The chat's own, so its approval policy sees the changes it worked out. */
  changes?: ReservationChanges;
  /** The person is an admin of the restaurant: what only an admin may do is offered too. */
  admin?: boolean;
}

/**
 * The assistant's tools. A read tool runs when the model calls it. A write tool runs only after the person approved
 * that exact call (`WRITE_TOOL_APPROVAL`). Both act through `VenueApi`, so the HTTP routes keep deciding what the
 * caller may do, what is valid, and what gets recorded.
 */
export function assistantTools({ api, today, timezone, layouts, changes = reservationChanges({ api, today }), admin = false }: ToolsContext) {
  const env = createToolEnv({ api, today, timezone });
  return {
    ...planTools,
    openScreen,
    findReservations: findReservationsTool(env),
    getReservation: getReservationTool(env),
    getFloorStatus: getFloorStatusTool(env),
    findFreeTables: findFreeTablesTool(env),
    checkDay: checkDayTool({ api, today }),
    getAvailableTimes: getAvailableTimesTool(env),
    explainTime: explainTimeTool(env),
    listTables: listTablesTool(env),
    listServices: listServicesTool(env),
    listWaitlist: listWaitlistTool(env),
    createReservation: createReservationTool(env),
    modifyReservation: modifyReservationTool(env),
    setReservationStatus: setReservationStatusTool(env),
    cancelReservation: cancelReservationTool(env),
    changeManyReservations: changeManyReservationsTool(env, admin),
    changeReservations: changes.tool,
    addWalkIn: addWalkInTool(env),
    addToWaitlist: addToWaitlistTool(env),
    seatFromWaitlist: seatFromWaitlistTool(env),
    removeFromWaitlist: removeFromWaitlistTool(env),
    ...setupTools({ api, today }),
    ...layoutTools(layouts),
    describeApp: describeAppTool(),
    readApp: readAppTool(api),
    changeApp: changeAppTool(api),
  };
}

export type AssistantTools = ReturnType<typeof assistantTools>;

/** The tools that only read. Each runs as soon as the model calls it. */
export const READ_TOOLS = [
  "findReservations",
  "getReservation",
  "getFloorStatus",
  "findFreeTables",
  "checkDay",
  "getAvailableTimes",
  "explainTime",
  "listTables",
  "listServices",
  "listWaitlist",
  "getSettings",
  "listTeam",
  "getLayouts",
  "describeApp",
  "readApp",
] as const satisfies readonly (keyof AssistantTools)[];

/** The tools that change something. Each of their calls waits for the person's approval, whatever its input. */
export const WRITE_TOOLS = [
  "createReservation",
  "modifyReservation",
  "setReservationStatus",
  "cancelReservation",
  "addWalkIn",
  "addToWaitlist",
  "seatFromWaitlist",
  "removeFromWaitlist",
  "changeManyReservations",
  "changeReservations",
  "saveOpeningHours",
  "removeOpeningHours",
  "saveTable",
  "addTables",
  "removeTable",
  "updateBookingRules",
  "updateOnlineBooking",
  "updatePublicProfile",
  "changeMemberRole",
  "removeMember",
  "changeApp",
  ...LAYOUT_WRITE_TOOLS,
] as const satisfies readonly (keyof AssistantTools)[];

/**
 * The tools only an admin is offered, because their routes take nobody else. The route still decides: this keeps the
 * assistant from proposing to the rest of the team what would be refused.
 */
export const ADMIN_TOOLS = [
  "listTeam",
  "saveOpeningHours",
  "removeOpeningHours",
  "saveTable",
  "addTables",
  "removeTable",
  "updateBookingRules",
  "updateOnlineBooking",
  "updatePublicProfile",
  "changeMemberRole",
  "removeMember",
] as const satisfies readonly (keyof AssistantTools)[];

export function offeredTools(tools: AssistantTools, role: string): (keyof AssistantTools)[] {
  const names = Object.keys(tools) as (keyof AssistantTools)[];
  if (role === "admin") return names;
  const withheld: readonly string[] = role === "write" ? ADMIN_TOOLS : [...ADMIN_TOOLS, ...WRITE_TOOLS];
  return names.filter((name) => !withheld.includes(name));
}

/**
 * The approval policy of every chat: a call runs without the person only when its tool is a known read, or one the app
 * runs itself: the seating plan, which is a draft that only the person can save, and opening a screen. A tool added later and left out of these lists therefore waits for approval, which is the safe way to be forgotten.
 */
export function assistantToolApproval({ toolCall }: { toolCall: { toolName: string } }): "not-applicable" | "user-approval" {
  return ([...READ_TOOLS, ...APP_TOOLS] as string[]).includes(toolCall.toolName) ? "not-applicable" : "user-approval";
}
