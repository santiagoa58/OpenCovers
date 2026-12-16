/**
 * The documents the assistant can be sent besides images, by the ending of the file's name. They are the formats the
 * provider of the offered models reads as a file, and the server accepts the same ones
 * (`apps/api/src/lib/assistant/attachments.ts`). The type sent is the one written here: a browser names a file's type
 * after the device it runs on, so the same CSV is a spreadsheet program's file on one and nothing at all on another.
 */
const DOCUMENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv",
  tsv: "text/tsv",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  xml: "text/xml",
  ics: "text/calendar",
  rtf: "application/rtf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** Images a device may give no type at all, named by their ending: an iPhone's own photo format on Windows, say. */
const IMAGE_ENDINGS: Record<string, string> = { heic: "image/heic", heif: "image/heif" };

const SHEET_TYPES = new Set([DOCUMENT_TYPES.csv, DOCUMENT_TYPES.tsv, DOCUMENT_TYPES.xls, DOCUMENT_TYPES.xlsx]);

const isImage = (mediaType: string) => mediaType.startsWith("image/");

/**
 * What the file picker offers. Images come first and by type, not by ending, so a phone still offers its camera and
 * its photos next to its files.
 */
export function attachmentAccept(documents: boolean): string {
  if (!documents) return "image/*";
  return ["image/*", ...Object.keys(DOCUMENT_TYPES).map((ending) => `.${ending}`), ...new Set(Object.values(DOCUMENT_TYPES))].join(",");
}

/**
 * The type a file is sent as, or null for a file the assistant cannot be sent. `documents` is whether the model in
 * use reads documents; every model reads images.
 */
export function attachmentType(file: { name: string; type: string }, documents: boolean): string | null {
  if (isImage(file.type)) return file.type;
  const ending = file.name.includes(".") ? (file.name.split(".").pop() ?? "").toLowerCase() : "";
  if (file.type === "" && Object.hasOwn(IMAGE_ENDINGS, ending)) return IMAGE_ENDINGS[ending];
  if (!documents) return null;
  if (Object.hasOwn(DOCUMENT_TYPES, ending)) return DOCUMENT_TYPES[ending];
  // A file with no ending the list knows is taken on the device's word when it names one of the same types.
  return Object.values(DOCUMENT_TYPES).includes(file.type) ? file.type : null;
}

/** Whether a file of this type needs a model that reads documents. */
export function isDocumentType(mediaType: string): boolean {
  return !isImage(mediaType);
}

export type AttachmentKind = "image" | "sheet" | "document";

/** What a file is to the person looking at its chip: a picture, a spreadsheet, or something to read. */
export function attachmentKind(mediaType: string): AttachmentKind {
  if (isImage(mediaType)) return "image";
  return SHEET_TYPES.has(mediaType) ? "sheet" : "document";
}
