import type { ApiError } from "./api-body";

/**
 * The JSON body of a response as the test expects it, with the refusal fields of the API's error body on top
 * (see `Reply` in api-body.ts). The one place a test says what shape a body has; `Response.json()` itself is `unknown`.
 */
export async function json<T = Record<never, never>>(res: Response): Promise<T & ApiError> {
  return (await res.json()) as T & ApiError;
}
