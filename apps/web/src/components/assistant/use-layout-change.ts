import { useQuery } from "@tanstack/react-query";
import { previewLayoutChange } from "@/lib/assistant-api";
import { isLayout, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/** A layout can change on another device while the card waits, so the card keeps asking what it would do. */
const REFRESH_MS = 20_000;

/** What a proposed change of the layouts would do as things are now. */
export function useLayoutChange(call: ToolCall, pending: boolean) {
  const { venueId } = useAssistantSession();
  return useQuery({
    queryKey: ["layout-proposal", venueId, call.id],
    queryFn: () => previewLayoutChange(venueId, { tool: call.name, input: call.input }),
    enabled: pending && isLayout(call),
    refetchInterval: REFRESH_MS,
  });
}
