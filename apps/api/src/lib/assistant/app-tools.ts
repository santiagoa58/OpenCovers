import { tool } from "ai";
import { z } from "zod";
import { appPath } from "./app-paths";
import { operationsAt, resolved, venueOperations, type Operation } from "./contract";
import { fitted } from "./fit";
import { redact } from "./redact";
import { fail } from "./tool-support";
import type { VenueAnswer, VenueApi } from "./venue-api";

/**
 * The general tools: the restaurant's own HTTP routes, reached as the signed-in person (ADR-0027, amendment of
 * 2026-12-17). Each route keeps its own role check, validation, idempotency and events; these tools add what the model
 * must not see (`redact`), what it must not reach (`appPath`) and how much it reads at once (`fitted`).
 */

const path = z
  .string()
  .min(1)
  .max(500)
  .describe("Path under the restaurant, as describeApp lists it, with each {placeholder} replaced by its value");

/** What an answer of a route becomes for the model: without private fields, and short enough to read. */
function shown(answer: VenueAnswer) {
  if (!answer.ok) {
    const details = answer.details === undefined ? {} : { details: redact(answer.details).value };
    return { ok: false as const, code: answer.code, ...details };
  }
  const { value, removed } = redact(answer.data);
  return { ok: true as const, ...fitted(value), ...(removed.length > 0 ? { private: removed } : {}) };
}

const ONLY_ON_SCREEN = "The person does this on its screen in the app: offer openScreen.";

/** The tool's answer for a path it may not send. */
const refused = (code: string) => (code === "only_on_screen" ? { ...fail(code), note: ONLY_ON_SCREEN } : fail(code));

export function readAppTool(api: VenueApi) {
  return tool({
    description:
      "Read anything of the restaurant the app shows: any GET route of describeApp. Answers the route's JSON, or the code it refused with. Fields listed in `private` (guest contacts, consent, guest ids, secrets) are never shown. A long answer is cut and says so.",
    inputSchema: z.object({
      path,
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe("The route's query parameters"),
    }),
    execute: async (input) => {
      const target = appPath(input.path);
      if (!target.ok) return refused(target.code);
      const query = Object.fromEntries(Object.entries(input.query ?? {}).map(([name, value]) => [name, String(value)]));
      return shown(await api.get(target.path, query));
    },
  });
}

/** Whether a call of `changeApp` names a path it may not send: it then runs at once, only to say why, and writes nothing. */
export function refusedAppChange({ toolName, input }: { toolName: string; input: unknown }): boolean {
  if (toolName !== "changeApp") return false;
  const at = (input as { path?: unknown } | null)?.path;
  return typeof at !== "string" || !appPath(at).ok;
}

/** The values a change is about to replace, read first, so that reversing it later has something exact to put back. */
async function replaced(api: VenueApi, at: string, body: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
  const now = await api.get(at, {});
  const data = now.ok ? redact(now.data).value : undefined;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
  const kept = Object.entries(data).filter(([name]) => name in body);
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

const WRITES = { POST: "post", PUT: "put", PATCH: "patch", DELETE: "delete" } as const;

export function changeAppTool(api: VenueApi) {
  return tool({
    description:
      "Make any change the app can make that no other tool makes: a POST, PUT, PATCH or DELETE route of describeApp, with the body it describes. The person sees the request on a card and applies it. Its Undo is the person asking you to reverse it: `before` in the answer holds the values it replaced. Answers the route's JSON, or the code it refused with.",
    inputSchema: z.object({
      method: z.enum(["POST", "PUT", "PATCH", "DELETE"]),
      path,
      body: z.record(z.string(), z.unknown()).optional().describe("The request body, as describeApp gives its schema"),
      summary: z.string().trim().min(1).max(300).describe("What the change does, in one plain sentence for the person, in their language"),
    }),
    execute: async (input, { toolCallId }) => {
      const target = appPath(input.path);
      if (!target.ok) return refused(target.code);
      const before = input.method === "POST" || !input.body ? undefined : await replaced(api, target.path, input.body);
      const answer = shown(await api[WRITES[input.method]](target.path, toolCallId, input.body));
      return answer.ok && before ? { ...answer, before } : answer;
    },
  });
}

/** One operation as the model needs it to call it: what it does, what it takes, and what it answers. */
function described({ method, path: at, spec }: Operation) {
  const parameters = (resolved(spec.parameters) as { name?: string }[] | undefined)?.filter((parameter) => parameter.name !== "venueId");
  const body = resolved(spec.requestBody) as { content?: Record<string, { schema?: unknown }> } | undefined;
  const responses = Object.entries((spec.responses ?? {}) as Record<string, unknown>).filter(([status]) => status.startsWith("2"));
  const answers = responses.map(([status, response]) => {
    const content = (resolved(response) as { content?: Record<string, { schema?: unknown }> }).content;
    return { status, schema: content?.["application/json"]?.schema };
  });
  return {
    method,
    path: at,
    summary: spec.summary,
    description: spec.description,
    ...(parameters?.length ? { parameters } : {}),
    ...(body ? { body: body.content?.["application/json"]?.schema } : {}),
    answers,
  };
}

export function describeAppTool() {
  return tool({
    description:
      "What the app can do, from its own reference. With no path: every route of the restaurant (method, path, summary). With a path: its parameters, the body it takes and what it answers. Use it before readApp or changeApp.",
    inputSchema: z.object({ path: path.optional().describe("A path from the list, with its {placeholders} or with values") }),
    execute: async (input) => {
      if (input.path === undefined) {
        return { ok: true as const, routes: venueOperations().map(({ method, path: at, spec }) => ({ method, path: at, summary: spec.summary })) };
      }
      const target = appPath(input.path);
      if (!target.ok) return refused(target.code);
      const found = operationsAt(input.path);
      return found.length === 0 ? fail("route_not_found") : { ok: true as const, ...fitted(found.map(described)) };
    },
  });
}
