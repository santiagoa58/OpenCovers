import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DURATION, EASE, RISE } from "./motion";

// The CSS tokens (index.css) and the Motion tokens (motion.ts) are one set written twice: they must not drift.
const css = readFileSync(path.resolve(import.meta.dirname, "../index.css"), "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();

describe("motion tokens", () => {
  it("lasts as long in CSS as in Motion, for every duration", () => {
    for (const [name, seconds] of Object.entries(DURATION)) {
      expect(token(`transition-duration-${name}`), name).toBe(`${Math.round(seconds * 1000)}ms`);
    }
  });

  it("has every curve the same in CSS as in Motion", () => {
    for (const [name, points] of Object.entries(EASE)) {
      expect(token(`ease-${name}`), name).toBe(`cubic-bezier(${points.join(", ")})`);
    }
  });

  it("a row rises as far in CSS as in Motion", () => {
    expect(token("motion-rise")).toBe(`${RISE}px`);
  });
});
