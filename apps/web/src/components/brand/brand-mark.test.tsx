import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandLogo, BrandMark } from "@/components/brand/brand-mark";

/** A file the brand build writes (`node docs/brand/build.mjs`). */
const brandFile = (path: string) => readFileSync(resolve(__dirname, "../../../../../docs/brand", path), "utf8");
const pathData = (svg: string) => [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1]);

describe("BrandMark", () => {
  it("draws the mark of the brand kit: a table, five seated chairs and the open seat", () => {
    const kit = brandFile("svg/mark.svg");
    const { container } = render(<BrandMark />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", /viewBox="([^"]+)"/.exec(kit)?.[1]);
    expect(svg?.querySelector("circle")).toHaveAttribute("r", /<circle[^>]* r="([^"]+)"/.exec(kit)?.[1]);
    const paths = [...(svg?.querySelectorAll("path") ?? [])];
    expect(paths.map((p) => p.getAttribute("d"))).toEqual(pathData(kit));
    expect(paths).toHaveLength(2);
  });

  it("takes its color from the text, and gives only the open seat the brand amber", () => {
    const { container } = render(<BrandMark className="text-primary" />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    const [seated, open] = [...(svg?.querySelectorAll("path") ?? [])];
    expect(open).toHaveClass("fill-brand-seat");
    expect(seated).not.toHaveAttribute("class");
    expect(svg?.querySelector("circle")).not.toHaveAttribute("class");
    for (const shape of svg?.querySelectorAll("circle, path") ?? []) expect(shape).not.toHaveAttribute("fill");
  });

  it("names the amber the brand kit uses for the open seat", () => {
    const seat = /<path fill="(#[0-9a-f]{6})"[^>]*\/><\/svg>/.exec(brandFile("svg/mark.svg"))?.[1];
    const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");
    expect(seat).toBeDefined();
    expect(css).toContain(`--brand-seat: ${seat};`);
    expect(css).toContain("--color-brand-seat: var(--brand-seat);");
  });
});

describe("BrandLogo", () => {
  it("writes the name beside the mark, and can leave it out", () => {
    const { container, rerender } = render(<BrandLogo />);
    expect(container).toHaveTextContent("OpenCovers");
    expect(container.querySelector("svg")).toBeInTheDocument();
    rerender(<BrandLogo showWordmark={false} />);
    expect(container).not.toHaveTextContent("OpenCovers");
    expect(container.querySelector("svg")).toBeInTheDocument();
  });
});
