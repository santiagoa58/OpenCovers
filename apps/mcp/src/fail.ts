import { ApiError } from "./client.js";

export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function retrySuffix(retryable: boolean | undefined): string {
  if (retryable === undefined) return "";
  return retryable ? " (retryable)" : " (not retryable)";
}

function messageOf(err: unknown): string {
  if (err instanceof ApiError) return `API error ${err.status}: ${err.code}${retrySuffix(err.retryable)}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

export function fail(err: unknown): ToolResult {
  return { isError: true, content: [{ type: "text", text: messageOf(err) }] };
}
