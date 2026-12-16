import { JPEG_QUALITY, JPEG_TYPE, isHeic, jpegOrientation, planImage, preparedName } from "./image-plan";

/** An image the browser could not open. `heic` is whether it was an iPhone's own format, which wants other advice. */
export class ImageNotReadable extends Error {
  constructor(readonly heic: boolean) {
    super(heic ? "HEIC image not readable" : "Image not readable");
  }
}

export interface Bitmap {
  width: number;
  height: number;
  close(): void;
}

/** What the browser does for the preparation, apart so a test can stand in for it. */
export interface ImageTools<B extends Bitmap = Bitmap> {
  /** Opens the image already upright, whatever its EXIF orientation says. */
  decode(file: Blob): Promise<B>;
  /** Draws the image at this size and encodes it as JPEG. */
  encode(bitmap: B, size: { width: number; height: number }): Promise<Blob>;
  /** The first bytes of the file, where a JPEG keeps its orientation. */
  head(file: Blob): Promise<Uint8Array>;
}

/**
 * The image as it should be sent: the file itself when it is a readable type, small enough and upright, else a JPEG of
 * it, upright and no larger than the assistant needs. With no tools (a browser that cannot decode images) a readable
 * file goes as it is. Throws ImageNotReadable for a file that cannot be opened, so nothing undecodable is sent.
 */
export async function prepareImage<B extends Bitmap>(
  file: File,
  tools: ImageTools<B> | null,
): Promise<File> {
  const heic = isHeic(file);
  if (!tools) {
    if (heic) throw new ImageNotReadable(true);
    return file;
  }
  const bitmap = await tools.decode(file).catch(() => {
    throw new ImageNotReadable(heic);
  });
  try {
    const orientation = file.type === JPEG_TYPE ? jpegOrientation(await tools.head(file)) : 1;
    const plan = planImage({ type: file.type, width: bitmap.width, height: bitmap.height, orientation });
    if (plan.keep) return file;
    const blob = await tools.encode(bitmap, plan);
    return new File([blob], preparedName(file.name), { type: JPEG_TYPE, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}

const HEAD_BYTES = 64 * 1024;

async function decodeUpright(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // A browser that does not know the option opens the file by its own default.
    return createImageBitmap(file);
  }
}

function drawUpright(bitmap: ImageBitmap, width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  if (!context) throw new Error("A canvas is not available");
  // A transparent PNG would turn black in a JPEG.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

function encodeJpeg(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: JPEG_TYPE, quality: JPEG_QUALITY });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be encoded"))), JPEG_TYPE, JPEG_QUALITY);
  });
}

const browserTools: ImageTools<ImageBitmap> = {
  decode: decodeUpright,
  encode: async (bitmap, { width, height }) => encodeJpeg(drawUpright(bitmap, width, height)),
  head: async (file) => new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()),
};

/** The browser's own tools, or null when it cannot decode images (no `createImageBitmap`). */
export function browserImageTools(): ImageTools<ImageBitmap> | null {
  return typeof createImageBitmap === "function" ? browserTools : null;
}
