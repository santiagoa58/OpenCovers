export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public retryable?: boolean,
  ) {
    super(code);
  }
}

const baseUrl = process.env.OPENCOVERS_BASE_URL ?? "http://localhost:3000";
// TODO(mcp): A missing OPENCOVERS_API_KEY becomes an empty apikey header, so every tool fails with "API error 401: unauthorized" and nothing says the key is unset (the README marks it required).
// Fail at startup in index.ts, or say "OPENCOVERS_API_KEY is not set" in the error.
const apiKey = process.env.OPENCOVERS_API_KEY ?? "";

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
  query?: Record<string, string | string[] | number | undefined>;
}

function buildQuery(query?: RequestOptions["query"]): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else {
      params.append(key, String(value));
    }
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: apiKey,
    "X-OpenCovers-Channel": "mcp",
  };
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;

  // TODO(mcp): fetch has no timeout and no catch. A hung API keeps the tool call open as long as the host waits, and a refused connection surfaces as "fetch failed" with no hint about OPENCOVERS_BASE_URL.
  // For a write the caller cannot tell whether it landed. Add AbortSignal.timeout and map network errors to a message that names the base URL and says to retry with the same idempotencyKey.
  const res = await fetch(`${baseUrl}${path}${buildQuery(options.query)}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  // TODO(mcp): JSON.parse throws on a body that is not JSON, such as a proxy 413 or 502 page or the API's plain "Internal Server Error" text (app.onError). The tool then returns a raw SyntaxError and the HTTP status is lost.
  // Parse inside a try and, on failure, throw ApiError with the status so fail() prints "API error 502: error".
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const body = data as { code?: string; retryable?: unknown } | undefined;
    throw new ApiError(
      body?.code ?? "error",
      res.status,
      typeof body?.retryable === "boolean" ? body.retryable : undefined,
    );
  }
  return data as T;
}
