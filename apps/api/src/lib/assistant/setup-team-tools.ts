import { tool } from "ai";
import { z } from "zod";
import type { SetupEnv } from "./setup-env";
import { alreadyRemoved, changeOf, memberView, rowsOf } from "./setup-helpers";
import { fail, segment } from "./tool-support";
import { role, userId } from "./setup-schemas";

export function listTeamTool({ api }: SetupEnv) {
  return tool({
    description: "The members of the team: name and role.",
    inputSchema: z.object({}),
    execute: async () => {
      const members = await rowsOf(api, "/members", "members");
      return "code" in members ? fail(members.code) : { ok: true as const, members: members.map(memberView) };
    },
  });
}

export function changeMemberRoleTool({ api }: SetupEnv) {
  return tool({
    description: "Change what a member of the team can do. The person approves it in the app before it is applied.",
    inputSchema: z.object({ userId, role }),
    execute: async (input, { toolCallId }) => {
      const members = await rowsOf(api, "/members", "members");
      if ("code" in members) return fail(members.code);
      const member = members.find((row) => row.userId === input.userId);
      if (!member) return fail("member_not_found");
      const before = memberView(member);
      const answer = await api.patch(`/members/${segment(input.userId)}`, toolCallId, { role: input.role });
      return answer.ok ? changeOf(before, { ...before, role: input.role }) : fail(answer.code);
    },
  });
}

export function removeMemberTool({ api }: SetupEnv) {
  return tool({
    description:
      "Take away a member's access to this restaurant. It cannot be undone: they would need a new invitation. The person approves it in the app, which gives them a few seconds to take the approval back.",
    inputSchema: z.object({ userId }),
    execute: async (input, { toolCallId }) => {
      const members = await rowsOf(api, "/members", "members");
      if ("code" in members) return fail(members.code);
      const member = members.find((row) => row.userId === input.userId);
      if (!member) return alreadyRemoved;
      const answer = await api.delete(`/members/${segment(input.userId)}`, toolCallId);
      return answer.ok ? { ok: true as const, before: memberView(member) } : fail(answer.code);
    },
  });
}
