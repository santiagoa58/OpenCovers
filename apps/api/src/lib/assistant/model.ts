import type { LanguageModel } from "ai";

/** The gateway model the assistant uses when `ASSISTANT_MODEL` is not set (ADR-0027). */
export const DEFAULT_ASSISTANT_MODEL = "anthropic/claude-sonnet-5.5";

let injected: LanguageModel | null = null;

/**
 * Replaces the model the assistant talks to, or restores the configured one with `null`. For tests and for an
 * instance that wires its own provider: the routes read the model through `assistantModel` and nothing else.
 */
export function setAssistantModel(model: LanguageModel | null): void {
  injected = model;
}

/**
 * The model of the in-app assistant, or null when the instance has none. A plain model id resolves through the
 * Vercel AI Gateway, which reads `AI_GATEWAY_API_KEY`, so without the key the assistant is off.
 */
export function assistantModel(env: Record<string, string | undefined> = process.env): LanguageModel | null {
  if (injected) return injected;
  if (!env.AI_GATEWAY_API_KEY) return null;
  return env.ASSISTANT_MODEL || DEFAULT_ASSISTANT_MODEL;
}
