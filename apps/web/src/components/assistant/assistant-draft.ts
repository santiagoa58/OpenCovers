import { useState } from "react";
import type { FileUIPart } from "ai";
import { useT } from "@/i18n";
import { attachmentType, isDocumentType } from "@/lib/assistant-files";
import { ImageNotReadable, browserImageTools, prepareImage } from "@/lib/prepare-image";

export interface AssistantSubmission {
  text: string;
  files: FileUIPart[];
}

interface Attachment {
  id: string;
  part: FileUIPart;
  bytes: number;
}

export function useAssistantDraft() {
  const t = useT();
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string>();
  const [reading, setReading] = useState(false);

  /** `documents` is whether the model in use reads documents; every model reads images. */
  async function add(files: File[], maxBytes: number, documents: boolean) {
    if (!files.length) return;
    setError(undefined);
    const types = files.map((file) => attachmentType(file, documents));
    if (types.includes(null)) {
      // A document in front of a model that reads only images is another problem than a file nothing can read.
      const readable = files.every((file) => attachmentType(file, true) !== null);
      setError(t(readable ? "assistant.attachment.imageType" : "assistant.attachment.fileType"));
      return;
    }
    if (files.some((file) => file.size === 0)) {
      setError(t("assistant.attachment.size", { mb: maxBytes / (1024 * 1024) }));
      return;
    }
    setReading(true);
    try {
      // A photo is made ready first, so the size that counts is the one sent. The photos share the room the other files leave.
      const documentBytes = files.reduce((sum, file, index) => (isDocumentType(types[index] ?? file.type) ? sum + file.size : sum), 0);
      const photos = files.filter((file, index) => !isDocumentType(types[index] ?? file.type)).length;
      const budget = (maxBytes - attachments.reduce((sum, item) => sum + item.bytes, 0) - documentBytes) / Math.max(1, photos);
      const ready = await Promise.all(files.map((file, index) => prepareFile(file, types[index] ?? file.type, budget)));
      const sizes = [...attachments.map((item) => item.bytes), ...ready.map((item) => item.file.size)];
      if (sizes.reduce((sum, size) => sum + size, 0) > maxBytes) {
        setError(t("assistant.attachment.size", { mb: maxBytes / (1024 * 1024) }));
        return;
      }
      const added = await Promise.all(ready.map(({ file, mediaType }) => readAttachment(file, mediaType)));
      setAttachments((previous) => [...previous, ...added]);
    } catch (failure) {
      setError(t(failureKey(failure)));
    } finally {
      setReading(false);
    }
  }

  function remove(id: string) {
    setAttachments((previous) => previous.filter((item) => item.id !== id));
    setError(undefined);
  }

  function take(): AssistantSubmission {
    const sent = { text: text.trim(), files: attachments.map(({ part }) => part) };
    setText("");
    setAttachments([]);
    setError(undefined);
    return sent;
  }

  return { text, setText, attachments, error, reading, add, remove, take };
}

export type AssistantDraft = ReturnType<typeof useAssistantDraft>;

/** The message for a file that could not be made ready: what to do about a photo the browser cannot open, else a plain failure. */
function failureKey(failure: unknown) {
  if (!(failure instanceof ImageNotReadable)) return "assistant.attachment.readFailed";
  return failure.heic ? "assistant.attachment.heic" : "assistant.attachment.imageUnreadable";
}

/** A photo goes as it is unless its format or its size keeps it from being sent; any other file goes as it is. */
async function prepareFile(file: File, mediaType: string, budget: number): Promise<{ file: File; mediaType: string }> {
  if (isDocumentType(mediaType)) return { file, mediaType };
  const prepared = await prepareImage(file, browserImageTools(), budget);
  return { file: prepared, mediaType: prepared === file ? mediaType : prepared.type };
}

/** The file as it is, in the form the chat carries it: its bytes untouched, under the type the assistant is told. */
export function readAttachment(file: File, mediaType: string): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const comma = typeof reader.result === "string" ? reader.result.indexOf(",") : -1;
      if (typeof reader.result !== "string" || comma < 0) return reject(new Error("Invalid attachment data"));
      // The browser writes the type it guessed into the data URL; the server checks it against the type sent.
      const url = `data:${mediaType};base64,${reader.result.slice(comma + 1)}`;
      resolve({ id: crypto.randomUUID(), bytes: file.size, part: { type: "file", mediaType, filename: file.name, url } });
    };
    reader.readAsDataURL(file);
  });
}
