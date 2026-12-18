import { tool } from "ai";
import { z } from "zod";
import { appPath } from "./app-paths";
import { operationsAt, resolved, venueOperations, type Operation } from "./contract";
import { fitted } from "./fit";
import { redact } from "./redact";
import { MAX_ROWS } from "./tool-inputs";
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

/** The requests of a `changeApp` call, as it was sent. */
const requestsOf = (input: unknown): unknown[] => {
  const requests = (input as { requests?: unknown } | null)?.requests;
  return Array.isArray(requests) ? requests : [];
};

/** Whether a call of `changeApp` names a path it may not send: it then runs at once, only to say why, and writes nothing. */
export function refusedAppChange({ toolName, input }: { toolName: string; input: unknown }): boolean {
  if (toolName !== "changeApp") return false;
  const requests = requestsOf(input);
  return requests.length === 0 || requests.some((request) => typeof (request as { path?: unknown } | null)?.path !== "string" || !appPath((request as { path: string }).path).ok);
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

const request = z.object({
  method: z.enum(["POST", "PUT", "PATCH", "DELETE"]),
  path,
  body: z.record(z.string(), z.unknown()).optional().describe("The request body, as describeApp gives its schema"),
});
type AppRequest = z.infer<typeof request>;

/** One request of a change: what the route answered, and the values it replaced. */
async function sendOne(api: VenueApi, { method, path: at, body }: AppRequest, key: string) {
  const target = appPath(at);
  if (!target.ok) return refused(target.code);
  const before = method === "POST" || !body ? undefined : await replaced(api, target.path, body);
  const answer = shown(await api[WRITES[method]](target.path, key, body));
  return answer.ok && before ? { ...answer, before } : answer;
}

/** One request of many in the answer: whether it was made, why not, and what it replaced. What the route answered is left out. */
function brief(one: AppRequest, answer: Awaited<ReturnType<typeof sendOne>>) {
  const at = { method: one.method, path: one.path };
  if (!answer.ok) return { ...at, ok: false as const, code: answer.code };
  return { ...at, ok: true as const, ...("before" in answer ? { before: answer.before } : {}) };
}

export function changeAppTool(api: VenueApi) {
  return tool({
    description:
      "Make any change the app can make that no other tool makes: one or many POST, PUT, PATCH or DELETE routes of describeApp, each with the body it describes. Send every request of one wish together, however many: the person sees them all on one card and applies them once. They are sent in order, and one that is refused does not stop the rest. Its Undo is the person asking you to reverse it: `before` holds the values a request replaced. Answers each route's JSON, or the code it refused with.",
    inputSchema: z.object({
      requests: z.array(request).min(1).max(MAX_ROWS),
      summary: z.string().trim().min(1).max(300).describe("What the change does as a whole, in one plain sentence for the person, in their language"),
    }),
    // TODO(assistant): the card shows paths and bodies as the model sent them, so a table shows by its internal id (a slug such as t5) and
    // not by name. Resolve table ids to names in the preview before the person sees it.
    execute: async ({ requests }, { toolCallId }) => {
      // A path that may not be sent refuses the whole change before anything is written: such a call was never shown to the person.
      const barred = requests.map((one) => appPath(one.path)).find((target) => !target.ok);
      if (barred && !barred.ok) return refused(barred.code);
      const [only] = requests;
      if (requests.length === 1 && only) return sendOne(api, only, toolCallId);
      const results = [];
      // One after the other: each takes its own locks, and a later one may build on an earlier one.
      for (const [index, one] of requests.entries()) results.push(brief(one, await sendOne(api, one, `${toolCallId}/${index}`)));
      const done = results.filter((result) => result.ok).length;
      const [first] = results;
      return done === 0 && first && !first.ok ? { ...fail(first.code), refused: results.length } : { ok: true as const, done, refused: results.length - done, ...fitted(results) };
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
