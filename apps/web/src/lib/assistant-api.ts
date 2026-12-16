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
  /** Reads documents (a PDF, a spreadsheet, a text document), besides the images every model reads. */
  documents: boolean;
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
const VENUE_DATA = [
  "agenda",
  "floor",
  "availability",
  "preshift",
  "waitlist",
  "reservation",
  "table-availability",
  "pacing",
  "tables",
  "services",
  "config",
  "online-booking",
  "public-profile",
  "members",
];

/** Reload every screen's view of the venue after a change was applied or undone. */
export function refreshVenueData(queryClient: QueryClient, venueId: string): Promise<unknown> {
  return Promise.all(VENUE_DATA.map((key) => queryClient.invalidateQueries({ queryKey: [key, venueId] })));
}

/** The chat's two ways of saying a file is the problem: the server would not take it, or the model could not read it. */
export const ATTACHMENT_REFUSED = "assistant_attachment_invalid";
export const FILE_UNREADABLE = "assistant_file_refused";
/** No model provider would take the file without keeping it. */
export const FILE_KEPT = "assistant_retention_unavailable";

/**
 * The code a failed chat carries, or null when it carries none. A request the server refuses answers with an API
 * error body; a model call that fails mid-answer leaves a bare code in the stream.
 */
export function chatErrorCode(error: Error): string | null {
  try {
    const code = (JSON.parse(error.message) as { code?: unknown } | null)?.code;
    if (typeof code === "string") return code;
  } catch {
    // Not an API error body.
  }
  return /^[a-z][a-z_]*$/.test(error.message) ? error.message : null;
}
