import { describe, expect, it } from "vitest";
import { personInitials } from "./format";

describe("personInitials", () => {
  it("takes the first letter of the first and the last name", () => {
    expect(personInitials("María José García López", "mj@example.com")).toBe("ML");
    expect(personInitials("  ana   ruiz ", null)).toBe("AR");
  });

  it("takes one letter from a single name", () => {
    expect(personInitials("Ana", "zoe@example.com")).toBe("A");
  });

  it("uses the email only when there is no name", () => {
    expect(personInitials("", "zoe@example.com")).toBe("Z");
    expect(personInitials(undefined, undefined)).toBe("?");
  });

  it("keeps a letter that is more than one code unit whole", () => {
    expect(personInitials("Émile 𝒵ola")).toBe("É𝒵");
  });
});
