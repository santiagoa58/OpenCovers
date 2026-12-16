import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAssistantDraft } from "./assistant-draft";

const MB = 1024 * 1024;
const file = (name: string, type: string, size = 3) => new File([new Uint8Array(size)], name, { type });

async function attach(files: File[], maxBytes = 8 * MB) {
  const hook = renderHook(() => useAssistantDraft());
  await act(() => hook.result.current.add(files, maxBytes, true));
  return hook.result.current;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a photo for the assistant", () => {
  it("is turned down with what to do when the browser cannot open an iPhone photo", async () => {
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("unsupported")));
    const draft = await attach([file("IMG_0042.HEIC", "image/heic")]);
    expect(draft.attachments).toEqual([]);
    expect(draft.error).toMatch(/share the photo as JPEG/);
  });

  it("is turned down when a browser with no way to open images is given an iPhone photo", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const draft = await attach([file("IMG_0042.heic", "")]);
    expect(draft.attachments).toEqual([]);
    expect(draft.error).toMatch(/share the photo as JPEG/);
  });

  it("is turned down when it is no image at all, with the other advice", async () => {
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("corrupt")));
    const draft = await attach([file("list.jpg", "image/jpeg")]);
    expect(draft.attachments).toEqual([]);
    expect(draft.error).toBe("Couldn't open this image. Try another photo or attach a screenshot of it.");
  });

  it("goes as it is when it is small and upright", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1200, height: 900, close }));
    const draft = await attach([file("list.jpg", "image/jpeg")]);
    expect(draft.error).toBeUndefined();
    expect(draft.attachments.map(({ part }) => part)).toEqual([{ type: "file", mediaType: "image/jpeg", filename: "list.jpg", url: "data:image/jpeg;base64,AAAA" }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("is not sent when it fails to be turned into a JPEG", async () => {
    // No canvas to draw on, so a photo that needs shrinking cannot be made ready: nothing is attached, and the person is told.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.stubGlobal("createImageBitmap", async () => ({ width: 4000, height: 3000, close: vi.fn() }));
    const draft = await attach([file("list.jpg", "image/jpeg")]);
    expect(draft.attachments).toEqual([]);
    expect(draft.error).toBe("Couldn't read the file. Attach it again.");
  });

  it("counts the size of what is sent, not of what was picked, against the limit", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1200, height: 900, close }));
    const draft = await attach([file("list.jpg", "image/jpeg", 2 * MB)], MB);
    expect(draft.attachments).toEqual([]);
    expect(draft.error).toBe("Attach up to 1 MB in total, with no empty files.");
  });
});
