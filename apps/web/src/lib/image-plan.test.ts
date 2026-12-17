import { describe, expect, it } from "vitest";
import { fittingSize, isHeic, preparedName, sentAsItIs } from "./image-plan";

describe("sentAsItIs", () => {
  it("sends a readable image that fits as it is, whatever its size in pixels", () => {
    expect(sentAsItIs({ type: "image/jpeg", size: 4_000_000 }, 8_000_000)).toBe(true);
    expect(sentAsItIs({ type: "image/PNG", size: 100 }, 8_000_000)).toBe(true);
  });

  it("does not send a format the models do not read, or an image over the limit", () => {
    for (const type of ["image/heic", "image/heif", "image/avif", "image/bmp", "image/tiff", ""]) expect(sentAsItIs({ type, size: 100 }, 8_000_000)).toBe(false);
    expect(sentAsItIs({ type: "image/jpeg", size: 8_000_001 }, 8_000_000)).toBe(false);
  });
});

describe("fittingSize", () => {
  it("keeps the size when the JPEG fits", () => {
    expect(fittingSize({ width: 4032, height: 3024 }, 1_000, 8_000)).toEqual({ width: 4032, height: 3024 });
  });

  it("shrinks each side by the square root of how much too large it is, keeping the proportions", () => {
    expect(fittingSize({ width: 4000, height: 3000 }, 16_000_000, 4_000_000)).toEqual({ width: 1900, height: 1425 });
  });

  it("never gives an image no pixels", () => {
    expect(fittingSize({ width: 100_000, height: 10 }, 1e12, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe("preparedName", () => {
  it("keeps the base name and ends it in .jpg", () => {
    expect(preparedName("IMG_0042.HEIC")).toBe("IMG_0042.jpg");
    expect(preparedName("guest list.final.png")).toBe("guest list.final.jpg");
    expect(preparedName("photo")).toBe("photo.jpg");
    expect(preparedName(".heic")).toBe(".heic.jpg");
  });
});

describe("isHeic", () => {
  it("knows the iPhone formats by type, or by name when the device gives no type", () => {
    expect(isHeic({ name: "a.jpg", type: "image/heic" })).toBe(true);
    expect(isHeic({ name: "a.jpg", type: "image/HEIF" })).toBe(true);
    expect(isHeic({ name: "IMG_1.HEIC", type: "" })).toBe(true);
    expect(isHeic({ name: "IMG_1.heif", type: "" })).toBe(true);
    expect(isHeic({ name: "a.jpg", type: "image/jpeg" })).toBe(false);
  });
});
