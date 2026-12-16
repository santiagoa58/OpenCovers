import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DURATION, EASE, RISE } from "./motion";

// The CSS tokens (index.css) and the Motion tokens (motion.ts) are one set written twice: they must not drift.
const css = readFileSync(path.resolve(import.meta.dirname, "../index.css"), "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();

describe("motion tokens", () => {
  it.each(Object.entries(DURATION))("%s lasts as long in CSS as in Motion", (name, seconds) => {
    expect(token(`transition-duration-${name}`)).toBe(`${Math.round(seconds * 1000)}ms`);
  });

  it.each(Object.entries(EASE))("the %s curve is the same in CSS as in Motion", (name, points) => {
    expect(token(`ease-${name}`)).toBe(`cubic-bezier(${points.join(", ")})`);
  });

  it("a row rises as far in CSS as in Motion", () => {
    expect(token("motion-rise")).toBe(`${RISE}px`);
  });
});
