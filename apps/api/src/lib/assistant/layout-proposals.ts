import type { LayoutsView } from "../layouts";
import { describeLayouts } from "./layout-describe";
import { readLayouts, readTables, refusalOf, sendRequest, type LayoutContext } from "./layout-api";
import { contentOf } from "./layout-changes";
import { inputs, type LayoutToolName } from "./layout-inputs";
import { planOf } from "./layout-plans";
import { NOTHING_CHANGES, refuse, type LayoutProposal, type LayoutSubject, type Plan, type Proposed, type Refusal } from "./layout-types";
import { record } from "./views";

/**
 * Floor layouts for the assistant (ADR-0032): one tool that reads them and four that propose a change. A proposal is
 * worked out and tried with the API's own dry run before the person sees it, so what cannot be done goes back to the
 * model as a reason it can act on and never becomes a card. It names the version it was made against, so it is applied
 * to those layouts or not at all.
 */

/** A choice gets its id when it is made, so the one that was not there before is the one this made. */
function subjectOf({ subject }: Plan, was: LayoutsView, view: LayoutsView): LayoutSubject {
  if (subject.kind !== "now" && subject.kind !== "planned") return subject;
  const known = new Set(was.choices.map((choice) => choice.id));
  const choiceId = view.choices.find((choice) => !known.has(choice.id))?.id;
  return { kind: view.on.choiceId === choiceId ? "now" : "planned", choiceId };
}

/** The proposal tried against `was`: what it would leave, or why it cannot be done. Nothing is written. */
async function tryOut(ctx: LayoutContext, name: LayoutToolName, input: unknown, was: LayoutsView): Promise<{ ok: true; plan: Plan; proposal: Proposed } | Refusal> {
  const plan = await planOf(ctx, name, input, was);
  if (!plan.ok) return plan;
  const answer = await sendRequest(ctx, { ...plan.request, body: { ...plan.request.body, expectedVersion: was.version, dryRun: true } }, "dry-run");
  if (!answer.ok) return refusalOf(answer);
  const view = answer.data as LayoutsView;
  if (contentOf(was) === contentOf(view)) return refuse(NOTHING_CHANGES, "The layouts are already like this, so there is nothing to change. Tell the person so.");
  return { ok: true, plan, proposal: { ok: true, subject: subjectOf(plan, was, view), was, view } };
}

/** Who changed the layouts after the version that the proposal was made against. */
async function changedSince({ api }: LayoutContext, input: unknown): Promise<Refusal> {
  const answer = await api.post("/layouts/undo", "dry-run", { expectedVersion: record(input).version, dryRun: true });
  return refusalOf(answer.ok ? { ok: false, code: "layouts_changed" } : answer);
}

async function propose(ctx: LayoutContext, name: LayoutToolName, input: unknown): Promise<LayoutProposal> {
  const now = await readLayouts(ctx);
  if (!now.ok) return now;
  if (now.view.version !== record(input).version) return changedSince(ctx, input);
  const tried = await tryOut(ctx, name, input, now.view);
  return tried.ok ? tried.proposal : tried;
}

async function apply(ctx: LayoutContext, name: LayoutToolName, input: unknown, toolCallId: string): Promise<LayoutProposal | { ok: true; already: true; view: LayoutsView }> {
  const now = await readLayouts(ctx);
  if (!now.ok) return now;
  const tried = await tryOut(ctx, name, input, now.view);
  if (now.view.version !== record(input).version) {
    // An approval sent again after its answer was lost finds its own change there. Anything else is not applied.
    return !tried.ok && tried.code === NOTHING_CHANGES ? { ok: true, already: true, view: now.view } : changedSince(ctx, input);
  }
  if (!tried.ok) return tried;
  const { plan, proposal } = tried;
  const answer = await sendRequest(ctx, { ...plan.request, body: { ...plan.request.body, expectedVersion: proposal.was.version } }, toolCallId);
  if (!answer.ok) return refusalOf(answer);
  const view = answer.data as LayoutsView;
  return { ok: true, subject: subjectOf(plan, proposal.was, view), was: proposal.was, view };
}

const isLayoutTool = (name: string): name is LayoutToolName => name in inputs;

export function layoutProposals(ctx: LayoutContext) {
  const refused = new Map<string, Refusal>();
  let waiting: string | undefined;

  return {
    /** The proposal of a card, worked out again from its tool call. Undefined for what is not one. */
    async preview(name: string, input: unknown): Promise<LayoutProposal | undefined> {
      if (!isLayoutTool(name) || !inputs[name].safeParse(input).success) return undefined;
      return propose(ctx, name, input);
    },

    /**
     * Whether a call can not become a card: it cannot be done, or another change of the layouts already waits for the
     * person. Such a call is answered with the reason and never writes.
     */
    async refuses({ toolName, toolCallId, input }: { toolName: string; toolCallId: string; input: unknown }): Promise<boolean> {
      if (!isLayoutTool(toolName)) return false;
      if (waiting !== undefined && waiting !== toolCallId) {
        refused.set(toolCallId, refuse("one_at_a_time", "Another change of the layouts already waits for the person. Propose this one after they decided."));
        return true;
      }
      waiting = toolCallId;
      const proposal = await propose(ctx, toolName, input);
      if (proposal.ok) return false;
      waiting = undefined;
      // A version that is behind stays behind, so `apply` can be left to tell this call sent twice from a late one.
      if (proposal.code !== "layouts_changed") refused.set(toolCallId, proposal);
      return true;
    },

    async run(name: LayoutToolName, input: unknown, toolCallId: string) {
      const refusal = refused.get(toolCallId);
      if (refusal) return refusal;
      waiting = undefined;
      return apply(ctx, name, input, toolCallId);
    },

    read: (at?: { date?: string; time?: string }) => readLayouts(ctx, at),
    readTables: () => readTables(ctx),
    describe: (view: LayoutsView, tables: { id: string; name: string }[]) => describeLayouts(view, tables, ctx.timezone),
  };
}
export type LayoutProposals = ReturnType<typeof layoutProposals>;
