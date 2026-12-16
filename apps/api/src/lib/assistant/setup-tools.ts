import { getSettingsTool, updateBookingRulesTool, updateOnlineBookingTool, updatePublicProfileTool } from "./setup-settings-tools";
import type { SetupEnv } from "./setup-env";
import { removeOpeningHoursTool, saveOpeningHoursTool } from "./setup-hours-tools";
import { removeTableTool, saveTableTool } from "./setup-table-tools";
import { addTablesTool } from "./setup-tables-add";
import { changeMemberRoleTool, listTeamTool, removeMemberTool } from "./setup-team-tools";

/**
 * The tools that set the restaurant up: opening hours, tables, booking rules, online booking, the public profile and
 * the team (ADR-0027). Each write answers with what was there `before`, so the staff app can offer Undo: null for
 * something new, and nothing at all when the call found things as it wanted them. That is also what an approval sent
 * again finds after its first answer was lost, and by then nobody knows what was there before.
 *
 * Kept out on purpose, because it would pass through the model's provider: API keys, invitation links and the email
 * account (secrets), and the email addresses of the team. The app shows those on their own screens.
 */
export function setupTools(env: SetupEnv) {
  return {
    getSettings: getSettingsTool(env),
    saveOpeningHours: saveOpeningHoursTool(env),
    removeOpeningHours: removeOpeningHoursTool(env),
    saveTable: saveTableTool(env),
    addTables: addTablesTool(env),
    removeTable: removeTableTool(env),
    updateBookingRules: updateBookingRulesTool(env),
    updateOnlineBooking: updateOnlineBookingTool(env),
    updatePublicProfile: updatePublicProfileTool(env),
    listTeam: listTeamTool(env),
    changeMemberRole: changeMemberRoleTool(env),
    removeMember: removeMemberTool(env),
  };
}
