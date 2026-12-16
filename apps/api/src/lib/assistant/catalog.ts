export interface AssistantCatalogModel {
  /** The model's id at the Vercel AI Gateway. */
  id: string;
  /** The name the picker shows. */
  name: string;
  /** Reads documents as attachments (PDF, spreadsheets, text documents), besides the images every offered model reads. */
  documents: boolean;
  /** Accepts a low reasoning effort, which keeps answers quick in the middle of a service. */
  lowReasoning: boolean;
}

/**
 * The models the assistant offers, in the order the picker shows them. The first is the default. The list is fixed
 * on purpose: the default never changes by itself when the gateway lists a new model, and nothing is asked of the
 * gateway before a chat starts. When the gateway retires one of them, a chat
 * with it fails with the gateway's own error: replace it here. Each line is what the gateway's catalog said of the
 * model when it was added (image and file input, tool calls, low reasoning effort).
 */
export const ASSISTANT_MODELS: readonly AssistantCatalogModel[] = [
  { id: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra", documents: true, lowReasoning: true },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", documents: true, lowReasoning: true },
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", documents: true, lowReasoning: true },
];

/** `ASSISTANT_MODEL` when it names a model of the list; otherwise the first of the list. */
export function defaultAssistantModel(
  models: readonly AssistantCatalogModel[] = ASSISTANT_MODELS,
  configured = process.env.ASSISTANT_MODEL,
): AssistantCatalogModel | undefined {
  return models.find((model) => model.id === configured) ?? models[0];
}
