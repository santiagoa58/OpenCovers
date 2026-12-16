import { z } from "zod";

const MODELS_URL = "https://ai-gateway.vercel.sh/v1/models";
const CATALOG_TTL = 60_000;
const PER_MILLION = 1_000_000;

/**
 * The models the assistant offers, in the order the picker shows them. The first one the gateway still serves is
 * the default. A fixed list, because the assistant's prompt and tools are tried against these and not against
 * whatever the gateway adds next; it is still checked against the live catalog, so a model the gateway retires
 * drops out of the picker instead of failing a chat. To change the picker, edit this list.
 */
export const ASSISTANT_MODELS: readonly string[] = ["openai/gpt-6.1-terra", "openai/gpt-6-luna", "openai/gpt-6.2-sol"];

const tokenCost = z.union([
  z.number().nonnegative(),
  z.string().regex(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i).transform(Number),
]).pipe(z.number().nonnegative());
const tiers = z.array(z.object({ cost: tokenCost })).default([]);
const modelEntry = z.object({
  id: z.string().regex(/^openai\/[a-z0-9._-]+$/),
  name: z.string().min(1),
  type: z.literal("language"),
  tags: z.array(z.string()),
  reasoning_options: z.array(z.object({ type: z.string(), values: z.array(z.string()).optional() })).nullish().catch(undefined),
  modalities: z.object({ input: z.array(z.string()), output: z.array(z.string()) }),
  pricing: z.object({ input: tokenCost, output: tokenCost, input_tiers: tiers, output_tiers: tiers }),
});

export interface AssistantCatalogModel {
  id: string;
  name: string;
  input: number;
  output: number;
  pdf: boolean;
  lowReasoning: boolean;
}

export function eligibleAssistantModels(entries: unknown[], offered: readonly string[] = ASSISTANT_MODELS): AssistantCatalogModel[] {
  return entries.flatMap((entry) => {
    const parsed = modelEntry.safeParse(entry);
    if (!parsed.success) return [];
    const { id, name, tags, modalities, pricing, reasoning_options } = parsed.data;
    if (!offered.includes(id)) return [];
    // Chat needs a streaming model with tool arguments and image input. A listed model that lost one of these is left out.
    if (!["tool-use", "structured-output"].every((tag) => tags.includes(tag))) return [];
    if (!modalities.input.includes("text") || !modalities.input.includes("image") || !modalities.output.includes("text")) return [];
    const input = Math.max(pricing.input, ...pricing.input_tiers.map((tier) => tier.cost));
    const output = Math.max(pricing.output, ...pricing.output_tiers.map((tier) => tier.cost));
    return [{
      id,
      name,
      input: input * PER_MILLION,
      output: output * PER_MILLION,
      pdf: modalities.input.includes("pdf"),
      lowReasoning: reasoning_options?.some((option) => option.type === "effort" && option.values?.includes("low")) ?? false,
    }];
  }).sort((a, b) => offered.indexOf(a.id) - offered.indexOf(b.id));
}

/** `ASSISTANT_MODEL` when it names an offered model the gateway serves; otherwise the first of the list that it serves. */
export function defaultAssistantModel(models: AssistantCatalogModel[], configured = process.env.ASSISTANT_MODEL) {
  return models.find((model) => model.id === configured) ?? models[0];
}

let cached: { models: AssistantCatalogModel[]; expires: number } | undefined;
let pending: Promise<AssistantCatalogModel[]> | undefined;

/** Share a refresh across venues. An expired list is never used to authorize a model call. */
export function assistantCatalog(): Promise<AssistantCatalogModel[]> {
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.models);
  pending ??= loadCatalog().finally(() => { pending = undefined; });
  return pending;
}

async function loadCatalog() {
  const response = await fetch(MODELS_URL, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`Assistant model catalog returned ${response.status}`);
  const { data } = z.object({ data: z.array(z.unknown()) }).parse(await response.json());
  const models = eligibleAssistantModels(data);
  cached = { models, expires: Date.now() + CATALOG_TTL };
  return models;
}
