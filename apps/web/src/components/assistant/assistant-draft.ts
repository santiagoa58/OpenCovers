import { useState } from "react";
import type { FileUIPart } from "ai";
import { useT } from "@/i18n";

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

  async function add(files: File[], maxBytes: number, pdf: boolean) {
    if (!files.length) return;
    setError(undefined);
    if (files.some((file) => !file.type.startsWith("image/") && !(pdf && file.type === "application/pdf"))) {
      setError(t(pdf ? "assistant.attachment.fileType" : "assistant.attachment.imageType"));
      return;
    }
    const bytes = [...attachments, ...files.map((file) => ({ bytes: file.size }))].reduce((sum, item) => sum + item.bytes, 0);
    if (bytes > maxBytes || files.some((file) => file.size === 0)) {
      setError(t("assistant.attachment.size", { mb: maxBytes / (1024 * 1024) }));
      return;
    }
    setReading(true);
    try {
      const added = await Promise.all(files.map(readAttachment));
      setAttachments((previous) => [...previous, ...added]);
    } catch {
      setError(t("assistant.attachment.readFailed"));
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

function readAttachment(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      if (typeof reader.result !== "string") return reject(new Error("Invalid attachment data"));
      resolve({ id: crypto.randomUUID(), bytes: file.size, part: { type: "file", mediaType: file.type, filename: file.name, url: reader.result } });
    };
    reader.readAsDataURL(file);
  });
}
