/**
 * What a photo needs before it is sent to the assistant: as little as possible. The model reads the photo as it is
 * (ADR-0034), so it goes untouched unless a hard limit says otherwise: a format the models do not read (an iPhone's
 * HEIC) is converted, and a photo larger than the attachment limit is made smaller, as little as it takes to fit.
 */

/** JPEG quality of a photo that has to be converted or made smaller: handwriting stays sharp. */
export const JPEG_QUALITY = 0.9;

export const JPEG_TYPE = "image/jpeg";

/** The image types every vision model reads as they are. Anything else (HEIC, AVIF, BMP, TIFF) is converted. */
const READABLE_TYPES = new Set([JPEG_TYPE, "image/png", "image/webp", "image/gif"]);

const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);

/** An iPhone's own photo format. Some devices give it a type, others none at all, so the name counts too. */
export function isHeic(file: { name: string; type: string }): boolean {
  const type = file.type.toLowerCase();
  return HEIC_TYPES.has(type) || (type === "" && /\.hei[cf]$/i.test(file.name));
}

/** Whether the file can go as it is: a type every model reads, within the bytes it may take. */
export function sentAsItIs(file: { type: string; size: number }, budget: number): boolean {
  return READABLE_TYPES.has(file.type.toLowerCase()) && file.size <= budget;
}

export interface Size {
  width: number;
  height: number;
}

/**
 * The size to draw an image at so that its JPEG, `bytes` long at `size`, fits in `budget`: the bytes of a JPEG grow
 * with its pixels, so each side shrinks by the square root, with a little room for the estimate.
 */
export function fittingSize(size: Size, bytes: number, budget: number): Size {
  const scale = Math.min(1, Math.sqrt(budget / bytes) * 0.95);
  return { width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)) };
}

/** The name of a converted image: the same base name, ending in `.jpg`. */
export function preparedName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base || name}.jpg`;
}
