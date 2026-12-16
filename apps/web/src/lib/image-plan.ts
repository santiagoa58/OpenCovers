/**
 * The longest side, in pixels, of a photo sent to the assistant. The vision models read an image at about this size
 * (they scale a larger one down themselves: OpenAI to fit 2048 px, Anthropic to 1568 px), so more pixels add bytes
 * and upload time and no legibility, while a smaller size starts to blur pencil and pen on a phone photo of a list.
 */
export const MAX_IMAGE_SIDE = 2048;

/** JPEG quality of a photo that is re-encoded: handwriting stays sharp, and a phone photo shrinks to a few hundred KB. */
export const JPEG_QUALITY = 0.85;

export const JPEG_TYPE = "image/jpeg";

/** The image types every vision model reads as they are. Anything else (HEIC, AVIF, BMP, TIFF) is converted. */
const READABLE_TYPES = new Set([JPEG_TYPE, "image/png", "image/webp", "image/gif"]);

const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);

/** An iPhone's own photo format. Some devices give it a type, others none at all, so the name counts too. */
export function isHeic(file: { name: string; type: string }): boolean {
  const type = file.type.toLowerCase();
  return HEIC_TYPES.has(type) || (type === "" && /\.hei[cf]$/i.test(file.name));
}

export interface ImageFacts {
  type: string;
  width: number;
  height: number;
  /** The EXIF orientation, 1 (upright) to 8. */
  orientation: number;
}

export type ImagePlan = { keep: true } | { keep: false; width: number; height: number };

/**
 * What to do with a decoded image: send the original bytes when they are already a readable type, small enough and
 * upright, else draw it upright at a size that fits (never larger than it is) and encode it as JPEG.
 */
export function planImage({ type, width, height, orientation }: ImageFacts): ImagePlan {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  if (scale === 1 && orientation <= 1 && READABLE_TYPES.has(type.toLowerCase())) return { keep: true };
  return { keep: false, width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The name of a converted image: the same base name, ending in `.jpg`. */
export function preparedName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base || name}.jpg`;
}

const SOI = 0xffd8;
const APP1 = 0xffe1;
const START_OF_SCAN = 0xffda;
const EXIF = 0x45786966;
const BIG_ENDIAN = 0x4d4d;
const LITTLE_ENDIAN = 0x4949;
const ORIENTATION_TAG = 0x0112;
const IFD_ENTRY_BYTES = 12;

/** The orientation in the Exif block that starts at `start` and ends before `end`, if it has one. */
function exifOrientation(view: DataView, start: number, end: number): number | undefined {
  // "Exif", two zero bytes, then a TIFF header: byte order, 42, and where the first directory begins.
  if (start + 14 > end || view.getUint32(start) !== EXIF) return undefined;
  const tiff = start + 6;
  const byteOrder = view.getUint16(tiff);
  if (byteOrder !== BIG_ENDIAN && byteOrder !== LITTLE_ENDIAN) return undefined;
  const little = byteOrder === LITTLE_ENDIAN;
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (directory + 2 > end) return undefined;
  const count = view.getUint16(directory, little);
  for (let index = 0; index < count; index++) {
    const entry = directory + 2 + index * IFD_ENTRY_BYTES;
    if (entry + IFD_ENTRY_BYTES > end) return undefined;
    if (view.getUint16(entry, little) === ORIENTATION_TAG) return view.getUint16(entry + 8, little);
  }
  return undefined;
}

/**
 * How a JPEG says it is turned (EXIF orientation, 1 to 8), read from its first bytes. 1 when it says nothing, when it
 * is not a JPEG, or when the bytes cut off before the answer.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4 || view.getUint16(0) !== SOI) return 1;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    // Past the headers, or not a marker at all: no Exif block follows.
    if (marker >>> 8 !== 0xff || marker === START_OF_SCAN) return 1;
    const end = Math.min(offset + 2 + view.getUint16(offset + 2), view.byteLength);
    const orientation = marker === APP1 ? exifOrientation(view, offset + 4, end) : undefined;
    if (orientation !== undefined) return orientation >= 1 && orientation <= 8 ? orientation : 1;
    offset = end;
  }
  return 1;
}
