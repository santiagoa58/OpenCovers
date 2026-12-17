import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readAttachment, useAssistantDraft } from "@/components/assistant/assistant-draft";
import { focusFirstError } from "@/lib/focus-first-error";
import { api } from "@/lib/api";
import { getAssistantCatalog } from "@/lib/assistant-api";
import type { GuestList } from "@/lib/guest-list";
import { useAssistantStore } from "@/stores/assistant-store";

/** The model that reads the list: the one the person chose in the assistant, else the default one. */
function useListModel(venueId: string) {
  const chosen = useAssistantStore((state) => state.model);
  const catalog = useQuery({
    queryKey: ["assistant-models", venueId],
    queryFn: () => getAssistantCatalog(venueId),
    staleTime: 30_000,
    retry: false,
  });
  const models = catalog.data?.models ?? [];
  const model = models.find((entry) => entry.id === chosen) ?? models.find((entry) => entry.id === catalog.data?.defaultModel) ?? models[0];
  return { catalog, model, maxBytes: catalog.data?.maxAttachmentBytes ?? 0 };
}

/** What the person gave the assistant to read, and the reading itself, which stops when the dialog closes. */
export function useReadList(venueId: string, onRead: (list: GuestList) => void) {
  const draft = useAssistantDraft();
  const { catalog, model, maxBytes } = useListModel(venueId);
  const [failure, setFailure] = useState<unknown>(null);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [tried, setTried] = useState(false);
  const busy = reading || draft.reading;
  const empty = draft.attachments.length === 0 && draft.text.trim() === "";

  async function send() {
    setReading(true);
    setFailure(null);
    const abort = new AbortController();
    request.current = abort;
    try {
      const files = draft.attachments.map(({ part }) => part);
      // Pasted words travel as a text file, so the model is told where they begin and end.
      if (draft.text.trim()) files.push((await readAttachment(new File([draft.text], "list.txt"), "text/plain")).part); // i18n-ok
      const list = await api.readGuestList(venueId, { model: model?.id, files }, abort.signal);
      // Closed meanwhile: the person went on to something else.
      if (!abort.signal.aborted) onRead(list);
    } catch (error) {
      if (!abort.signal.aborted) setFailure(error);
    } finally {
      if (!abort.signal.aborted) setReading(false);
    }
  }

  async function read(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!empty) return send();
    setTried(true);
    focusFirstError(event.currentTarget as HTMLElement);
  }

  return { catalog, draft, model, maxBytes, failure, setFailure, reading, busy, nothingGiven: tried && empty, read };
}

export type ReadList = ReturnType<typeof useReadList>;
