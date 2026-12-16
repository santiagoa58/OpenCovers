import { describe, expect, it, vi } from "vitest";
import { type ImageTools, ImageNotReadable, prepareImage } from "./prepare-image";

const SIDEWAYS = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe1, 0, 30, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0xff, 0xda, 0, 2,
]);

function toolsFor(width: number, height: number, head = new Uint8Array()) {
  const close = vi.fn();
  const encode = vi.fn(async () => new Blob(["jpeg"], { type: "image/jpeg" }));
  const tools: ImageTools = { decode: vi.fn(async () => ({ width, height, close })), encode, head: async () => head };
  return { tools, encode, close };
}

const photo = (name: string, type: string) => new File(["bytes"], name, { type });

describe("prepareImage", () => {
  it("keeps the original of a small, upright photo", async () => {
    const { tools, encode, close } = toolsFor(1200, 900);
    const file = photo("list.jpg", "image/jpeg");
    expect(await prepareImage(file, tools)).toBe(file);
    expect(encode).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps a small PNG screenshot as it is", async () => {
    const { tools, encode } = toolsFor(1440, 900);
    const file = photo("Screenshot.png", "image/png");
    expect(await prepareImage(file, tools)).toBe(file);
    expect(encode).not.toHaveBeenCalled();
  });

  it("sends a large photo as a JPEG that fits, under its own base name", async () => {
    const { tools, encode } = toolsFor(4032, 3024);
    const prepared = await prepareImage(photo("IMG_0042.jpeg", "image/jpeg"), tools);
    expect(encode).toHaveBeenCalledWith(expect.anything(), { keep: false, width: 2048, height: 1536 });
    expect(prepared).toMatchObject({ name: "IMG_0042.jpg", type: "image/jpeg" });
  });

  it("draws a sideways photo upright even when it is small", async () => {
    const { tools, encode } = toolsFor(900, 1200, SIDEWAYS);
    const prepared = await prepareImage(photo("a.jpg", "image/jpeg"), tools);
    expect(encode).toHaveBeenCalledOnce();
    expect(prepared.type).toBe("image/jpeg");
  });

  it("converts an iPhone photo, even a small one, and even when the device gave it no type", async () => {
    for (const file of [photo("IMG_1.HEIC", "image/heic"), photo("IMG_2.heif", "")]) {
      const { tools, encode } = toolsFor(800, 600);
      const prepared = await prepareImage(file, tools);
      expect(encode).toHaveBeenCalledOnce();
      expect(prepared).toMatchObject({ name: file.name.replace(/\.hei[cf]$/i, ".jpg"), type: "image/jpeg" });
    }
  });

  it("refuses a photo the browser cannot open, and says whether it was an iPhone format", async () => {
    const tools: ImageTools = { decode: async () => Promise.reject(new Error("no decoder")), encode: vi.fn(), head: async () => new Uint8Array() };
    await expect(prepareImage(photo("a.heic", "image/heic"), tools)).rejects.toMatchObject({ heic: true });
    await expect(prepareImage(photo("a.jpg", "image/jpeg"), tools)).rejects.toBeInstanceOf(ImageNotReadable);
    await expect(prepareImage(photo("a.jpg", "image/jpeg"), tools)).rejects.toMatchObject({ heic: false });
    expect(tools.encode).not.toHaveBeenCalled();
  });

  it("with no decoder in the browser, sends a readable image as it is and refuses an iPhone one", async () => {
    const file = photo("a.webp", "image/webp");
    expect(await prepareImage(file, null)).toBe(file);
    await expect(prepareImage(photo("a.heic", "image/heic"), null)).rejects.toMatchObject({ heic: true });
  });

  it("closes the bitmap when it cannot be encoded", async () => {
    const { tools, close } = toolsFor(4000, 3000);
    tools.encode = async () => Promise.reject(new Error("canvas"));
    await expect(prepareImage(photo("a.jpg", "image/jpeg"), tools)).rejects.toThrow("canvas");
    expect(close).toHaveBeenCalledOnce();
  });
});
