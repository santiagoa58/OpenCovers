import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { BASE_ERROR_CODES } from "better-auth";
import { describe, expect, it } from "vitest";
import { AREAS, CATALOG } from "./catalog";

// Text nothing shows is still read, translated and kept in step by whoever touches the catalog. These tests keep
// it out: a key must be written somewhere in the app, or be one that the app builds from a value (`a.b.${value}`).

const SRC = resolve(__dirname, "..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "catalog" || name === "test" ? [] : sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "test-setup.ts" ? [path] : [];
  });
}
const app = sources(SRC).map((path) => readFileSync(path, "utf8")).join("\n");

// `elements.${type}` in the source makes `elements.` a prefix the app fills in while it runs.
const areas = Object.keys(AREAS).join("|");
const built = [...app.matchAll(new RegExp("`((?:" + areas + ")\\.[\\w.-]*)\\$\\{", "g"))].map((match) => match[1] as string);

describe("the catalog has nothing the app cannot show", () => {
  const keys = Object.keys(CATALOG.en);

  it("finds the keys the app builds from a value", () => {
    expect(built).toContain("errors.api.");
    expect(built).toContain("elements.");
  });

  it("uses every key: written out in the app, or built from a value", () => {
    const unused = keys.filter(
      (key) => !app.includes(`"${key}"`) && !app.includes(`'${key}'`) && !app.includes(`\`${key}\``) && !built.some((prefix) => key.startsWith(prefix)),
    );
    expect(unused, `no code reads these keys (remove them from both languages):\n${unused.join("\n")}`).toEqual([]);
  });

  it("has sign-in messages only for codes the sign-in service or the API can answer", () => {
    const api = readFileSync(resolve(SRC, "../../api/src/lib/auth.ts"), "utf8");
    const known = (code: string) => code in BASE_ERROR_CODES || api.includes(`"${code}"`);
    const unknown = keys.filter((key) => key.startsWith("errors.auth.")).map((key) => key.slice("errors.auth.".length)).filter((code) => !known(code));
    expect(unknown, "codes nothing answers any more").toEqual([]);
  });
});
