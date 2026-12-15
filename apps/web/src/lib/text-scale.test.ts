import { afterEach, describe, expect, it } from "vitest";
import { textScale } from "./text-scale";

describe("textScale", () => {
  afterEach(() => {
    document.documentElement.style.fontSize = "";
  });

  it("is 1 at the usual text size", () => {
    document.documentElement.style.fontSize = "16px";
    expect(textScale()).toBe(1);
  });

  it("follows a larger root font size, which is how the browser applies the phone's text setting", () => {
    document.documentElement.style.fontSize = "24px";
    expect(textScale()).toBe(1.5);
    document.documentElement.style.fontSize = "32px";
    expect(textScale()).toBe(2);
  });

  it("falls back to 1 when the size cannot be read", () => {
    document.documentElement.style.fontSize = "";
    expect(textScale()).toBe(1);
  });
});
