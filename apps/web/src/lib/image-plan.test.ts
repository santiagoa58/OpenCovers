import { describe, expect, it } from "vitest";
import { MAX_IMAGE_SIDE, isHeic, jpegOrientation, planImage, preparedName } from "./image-plan";

describe("planImage", () => {
  const upright = { type: "image/jpeg", width: 1600, height: 1200, orientation: 1 };

  it("keeps a readable image that is small enough and upright", () => {
    expect(planImage(upright)).toEqual({ keep: true });
    expect(planImage({ ...upright, type: "image/png", width: MAX_IMAGE_SIDE, height: 100 })).toEqual({ keep: true });
    expect(planImage({ ...upright, orientation: 0 })).toEqual({ keep: true });
  });

  it("shrinks a larger image so its longest side fits, keeping its proportions", () => {
    expect(planImage({ ...upright, width: 4032, height: 3024 })).toEqual({ keep: false, width: 2048, height: 1536 });
    expect(planImage({ ...upright, width: 3024, height: 4032 })).toEqual({ keep: false, width: 1536, height: 2048 });
  });

  it("draws a turned image again at its own size, never larger", () => {
    for (const orientation of [2, 3, 6, 8]) {
      expect(planImage({ ...upright, orientation })).toEqual({ keep: false, width: 1600, height: 1200 });
    }
  });

  it("converts a format the models do not read", () => {
    for (const type of ["image/heic", "image/heif", "image/avif", "image/bmp", "image/tiff"]) {
      expect(planImage({ ...upright, type })).toEqual({ keep: false, width: 1600, height: 1200 });
    }
  });

  it("never gives an image no pixels", () => {
    expect(planImage({ ...upright, width: 100_000, height: 10 })).toEqual({ keep: false, width: 2048, height: 1 });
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
  });

  it("does not take another image for one", () => {
    expect(isHeic({ name: "a.jpg", type: "image/jpeg" })).toBe(false);
    expect(isHeic({ name: "a.heic", type: "image/jpeg" })).toBe(false);
    expect(isHeic({ name: "a.png", type: "" })).toBe(false);
  });
});

/** A JPEG that starts with an Exif block holding one directory entry: the orientation. */
function jpegWith(orientation: number, { little = false, before = [] as number[] } = {}): Uint8Array {
  const u16 = (value: number) => (little ? [value & 0xff, value >> 8] : [value >> 8, value & 0xff]);
  const u32 = (value: number) => (little ? [value, 0, 0, 0] : [0, 0, 0, value]);
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = exif.length + 2;
  return Uint8Array.from([0xff, 0xd8, ...before, 0xff, 0xe1, length >> 8, length & 0xff, ...exif, 0xff, 0xda, 0, 2]);
}

describe("jpegOrientation", () => {
  it("reads the orientation of a phone photo, in either byte order", () => {
    expect(jpegOrientation(jpegWith(6))).toBe(6);
    expect(jpegOrientation(jpegWith(3, { little: true }))).toBe(3);
    expect(jpegOrientation(jpegWith(8, { little: true }))).toBe(8);
  });

  it("passes over the blocks before the Exif one", () => {
    const jfif = [0xff, 0xe0, 0, 4, 0, 0];
    expect(jpegOrientation(jpegWith(6, { before: jfif }))).toBe(6);
  });

  it("answers upright for anything it cannot read", () => {
    expect(jpegOrientation(new Uint8Array())).toBe(1);
    expect(jpegOrientation(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe(1);
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0]))).toBe(1);
    expect(jpegOrientation(jpegWith(9))).toBe(1);
    expect(jpegOrientation(jpegWith(6).slice(0, 20))).toBe(1);
  });
});
