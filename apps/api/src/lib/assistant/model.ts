import { gateway, type LanguageModel } from "ai";

/** How the server proves itself to the Vercel AI Gateway. */
export type AssistantAuth = "api-key" | "oidc";

let injected: LanguageModel | null = null;

/**
 * Replaces the model the assistant talks to, or restores the configured one with `null`. For tests and for an
 * instance that wires its own provider: the routes read the model through `assistantModel` and nothing else.
 */
export function setAssistantModel(model: LanguageModel | null): void {
  injected = model;
}

/**
 * The credential the gateway provider will use, in its own order, or null when the instance has none.
 *
 * - `AI_GATEWAY_API_KEY`: a key from the gateway dashboard. It works on any host.
 * - A Vercel OIDC token, with no key to store: Vercel gives one to every request of an app it runs (`VERCEL=1`),
 *   and `vercel env pull` writes a short-lived one, `VERCEL_OIDC_TOKEN`, for local development. No other host
 *   has one, so Docker Compose and Cloud Run need the key.
 */
export function assistantAuth(env: Record<string, string | undefined> = process.env): AssistantAuth | null {
  if (env.AI_GATEWAY_API_KEY) return "api-key";
  if (env.VERCEL_OIDC_TOKEN || env.VERCEL === "1") return "oidc";
  return null;
}

export function assistantEnabled(): boolean {
  return injected !== null || assistantAuth() !== null;
}

/** The route resolves this ID against the eligible gateway catalog before streaming. */
export function assistantModel(id: string): LanguageModel {
  return injected ?? gateway(id);
}
