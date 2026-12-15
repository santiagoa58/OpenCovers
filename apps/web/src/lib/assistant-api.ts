import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

/** Where the chat of one venue is posted. The venue is in the path: the assistant never chooses it. */
export function assistantChatPath(venueId: string): string {
  return `/v1/venues/${encodeURIComponent(venueId)}/assistant/chat`;
}

/** Whether this server has the assistant turned on (a credential for the Vercel AI Gateway). */
export async function getAssistantStatus(venueId: string): Promise<{ enabled: boolean }> {
  const res = await fetch(`/v1/venues/${encodeURIComponent(venueId)}/assistant`, { credentials: "same-origin" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string } | null;
    throw new ApiError(body?.code ?? "error", res.status);
  }
  return (await res.json()) as { enabled: boolean };
}

export interface AssistantCatalogModel {
  id: string;
  name: string;
  input: number;
  output: number;
  pdf: boolean;
}

export interface AssistantCatalog {
  models: AssistantCatalogModel[];
  defaultModel: string | null;
  maxAttachmentBytes: number;
}

export async function getAssistantCatalog(venueId: string): Promise<AssistantCatalog> {
  const res = await fetch(`/v1/venues/${encodeURIComponent(venueId)}/assistant/models`, { credentials: "same-origin" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string } | null;
    throw new ApiError(body?.code ?? "error", res.status);
  }
  return (await res.json()) as AssistantCatalog;
}

/** What a change made through the assistant can alter on the other screens. */
const VENUE_DATA = ["agenda", "floor", "availability", "preshift", "waitlist", "reservation", "table-availability", "pacing"];

/** Reload every screen's view of the venue after a change was applied or undone. */
export function refreshVenueData(queryClient: QueryClient, venueId: string): Promise<unknown> {
  return Promise.all(VENUE_DATA.map((key) => queryClient.invalidateQueries({ queryKey: [key, venueId] })));
}
