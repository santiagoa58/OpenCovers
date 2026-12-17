import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { isScreenOnly, pathSegments } from "./app-paths";

/**
 * The HTTP contract, `docs/contract/openapi.yaml`, read from the repository as it is. The API's image copies it to
 * the same place (apps/api/Dockerfile), so `describeApp` answers from the one source of truth everywhere.
 */
export const CONTRACT_FILE = new URL("../../../../../docs/contract/openapi.yaml", import.meta.url);

/** Every route of the restaurant is under this path of the contract; the tools take what follows it. */
const VENUE = "/venues/{venueId}";
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {});

let contract: Json | undefined;
const loaded = (): Json => (contract ??= object(parse(readFileSync(CONTRACT_FILE, "utf8"))));

export interface Operation {
  method: string;
  /** Relative to the restaurant, with the contract's `{placeholders}`. */
  path: string;
  spec: Json;
}

/** The operations of the restaurant's routes, except those the person reaches only on a screen. */
export function venueOperations(): Operation[] {
  return Object.entries(object(loaded().paths)).flatMap(([full, item]) => {
    if (!full.startsWith(`${VENUE}/`)) return [];
    const path = full.slice(VENUE.length);
    if (isScreenOnly(path)) return [];
    return METHODS.filter((method) => object(item)[method] !== undefined).map((method) => ({ method: method.toUpperCase(), path, spec: object(object(item)[method]) }));
  });
}

/** `#/components/schemas/Reservation` and the like, followed inside the contract. */
function follow(ref: string): unknown {
  return ref
    .replace(/^#\//, "")
    .split("/")
    .reduce<unknown>((at, part) => object(at)[part], loaded());
}

/** A piece of the contract with every `$ref` replaced by what it points to. A reference back into itself stays a name. */
export function resolved(value: unknown, seen: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item) => resolved(item, seen));
  if (typeof value !== "object" || value === null) return value;
  const ref = (value as Json).$ref;
  if (typeof ref === "string") return seen.includes(ref) ? { $ref: ref.split("/").at(-1) } : resolved(follow(ref), [...seen, ref]);
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, resolved(item, seen)]));
}

/** How many segments of a route are fixed words that match the path asked for, or -1 when it does not match. */
function matchScore(template: string, asked: readonly string[]): number {
  const parts = template.split("/").filter(Boolean);
  if (parts.length !== asked.length) return -1;
  let fixed = 0;
  for (const [index, part] of parts.entries()) {
    if (part.startsWith("{")) continue;
    if (part !== asked[index]) return -1;
    fixed += 1;
  }
  return fixed;
}

/** The operations at a path, written with its placeholders or its values. The most specific route wins. */
export function operationsAt(path: string): Operation[] {
  const parsed = pathSegments(path);
  if (!parsed.ok) return [];
  const scored = venueOperations().map((operation) => ({ operation, score: matchScore(operation.path, parsed.segments) }));
  const best = Math.max(-1, ...scored.map((row) => row.score));
  return best < 0 ? [] : scored.filter((row) => row.score === best).map((row) => row.operation);
}
