import { describe, expect, it, vi } from "vitest";
import { type ImageTools, ImageNotReadable, prepareImage } from "./prepare-image";

const LIMIT = 8 * 1024 * 1024;

/** A browser that opens an image of this size and encodes it to `bytesAt(size)` bytes. */
function toolsFor(width: number, height: number, bytesAt = (size: { width: number; height: number }) => size.width * size.height) {
  const close = vi.fn();
  const encode = vi.fn(async (_bitmap: unknown, size: { width: number; height: number }) => new Blob([new Uint8Array(bytesAt(size))], { type: "image/jpeg" }));
  const tools: ImageTools = { decode: vi.fn(async () => ({ width, height, close })), encode };
  return { tools, encode, close };
}

const photo = (name: string, type: string, bytes = 5) => new File([new Uint8Array(bytes)], name, { type });

describe("prepareImage", () => {
  it("sends a phone photo as it is, at its full size, when it fits", async () => {
    const { tools, encode, close } = toolsFor(4032, 3024);
    const file = photo("IMG_0042.jpeg", "image/jpeg", 4_000_000);
    expect(await prepareImage(file, tools, LIMIT)).toBe(file);
    expect(encode).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("converts an iPhone photo at its full size, even when the device gave it no type", async () => {
    for (const file of [photo("IMG_1.HEIC", "image/heic"), photo("IMG_2.heif", "")]) {
      // About a third of a byte for each pixel, as a phone photo's JPEG has.
      const { tools, encode } = toolsFor(4032, 3024, ({ width, height }) => Math.round((width * height) / 3));
      const prepared = await prepareImage(file, tools, LIMIT);
      expect(encode).toHaveBeenCalledExactlyOnceWith(expect.anything(), { width: 4032, height: 3024 });
      expect(prepared).toMatchObject({ name: file.name.replace(/\.hei[cf]$/i, ".jpg"), type: "image/jpeg" });
    }
  });

  it("makes a photo over the limit smaller, only as far as it takes to fit", async () => {
    const { tools, encode } = toolsFor(8064, 6048);
    const prepared = await prepareImage(photo("big.jpg", "image/jpeg", LIMIT + 1), tools, LIMIT);
    expect(prepared.size).toBeLessThanOrEqual(LIMIT);
    expect(prepared.size).toBeGreaterThan(LIMIT * 0.8);
    expect(encode).toHaveBeenCalledTimes(2);
  });

  it("refuses a photo the browser cannot open, and says whether it was an iPhone format", async () => {
    const tools: ImageTools = { decode: async () => Promise.reject(new Error("no decoder")), encode: vi.fn() };
    await expect(prepareImage(photo("a.heic", "image/heic"), tools, LIMIT)).rejects.toMatchObject({ heic: true });
    await expect(prepareImage(photo("a.jpg", "image/jpeg"), tools, LIMIT)).rejects.toBeInstanceOf(ImageNotReadable);
    await expect(prepareImage(photo("a.jpg", "image/jpeg"), tools, LIMIT)).rejects.toMatchObject({ heic: false });
    expect(tools.encode).not.toHaveBeenCalled();
  });

  it("with no decoder in the browser, sends a readable image as it is and refuses an iPhone one", async () => {
    const file = photo("a.webp", "image/webp");
    expect(await prepareImage(file, null, LIMIT)).toBe(file);
    await expect(prepareImage(photo("a.heic", "image/heic"), null, LIMIT)).rejects.toMatchObject({ heic: true });
  });

  it("closes the bitmap when it cannot be encoded", async () => {
    const { tools, close } = toolsFor(4000, 3000);
    tools.encode = async () => Promise.reject(new Error("canvas"));
    await expect(prepareImage(photo("a.heic", "image/heic"), tools, LIMIT)).rejects.toThrow("canvas");
    expect(close).toHaveBeenCalledOnce();
  });
});
