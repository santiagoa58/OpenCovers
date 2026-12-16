import { describe, expect, it } from "vitest";
import { attachmentType } from "./assistant-files";

describe("attachmentType for an iPhone photo", () => {
  it("is an image by its ending when the device gives no type, even for a model that reads only images", () => {
    expect(attachmentType({ name: "IMG_0042.HEIC", type: "" }, false)).toBe("image/heic");
    expect(attachmentType({ name: "IMG_0042.heif", type: "" }, true)).toBe("image/heif");
  });

  it("keeps the type the device gives", () => {
    expect(attachmentType({ name: "IMG_0042.heic", type: "image/heic" }, false)).toBe("image/heic");
  });

  it("still turns down a file with no type that is no image", () => {
    expect(attachmentType({ name: "backup.zip", type: "" }, false)).toBeNull();
  });
});
