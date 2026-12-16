import type { Context } from "hono";
import { ERRORS, errorBody, type ErrorCode } from "../lib/errors";
import type { AppEnv } from "./types";

/** Shared HTTP error representation for extracted route modules. */
export function sendError(c: Context<AppEnv>, code: ErrorCode, extra?: Parameters<typeof errorBody>[1]) {
  return c.json(errorBody(code, extra), ERRORS[code].status);
}
