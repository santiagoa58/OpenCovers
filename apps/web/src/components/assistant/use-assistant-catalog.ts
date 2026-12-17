import { useQuery } from "@tanstack/react-query";
import type { UIMessage } from "ai";
import { getAssistantCatalog, getAssistantStatus } from "@/lib/assistant-api";
import { isDocumentType } from "@/lib/assistant-files";
import { useAssistantStore } from "@/stores/assistant-store";
import type { AssistantSubmission } from "./assistant-draft";
import { holdsDocument } from "./chat-turns";

/** What the server says of the assistant, and the models it offers. Neither is asked while the panel is closed. */
export function useAssistantCatalog(venueId: string, open: boolean) {
  const assistantStatus = useQuery({
    queryKey: ["assistant", venueId],
    queryFn: () => getAssistantStatus(venueId),
    enabled: open,
    staleTime: 60_000,
  });
  const catalog = useQuery({
    queryKey: ["assistant-models", venueId],
    queryFn: () => getAssistantCatalog(venueId),
    enabled: open && assistantStatus.data?.enabled === true,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  return { assistantStatus, catalog, maxAttachmentBytes: catalog.data?.maxAttachmentBytes ?? 0 };
}

type Catalog = ReturnType<typeof useAssistantCatalog>["catalog"];

/** The model in use: the one the person chose, else the server's default, else the first that can go on with the conversation. */
export function useModelChoice(catalog: Catalog, messages: UIMessage[], attachments: { part: AssistantSubmission["files"][number] }[]) {
  const selectedModel = useAssistantStore((state) => state.model);
  const setSelectedModel = useAssistantStore((state) => state.setModel);
  const needsDocuments = attachments.some(({ part }) => isDocumentType(part.mediaType)) || holdsDocument(messages);
  const models = catalog.data?.models ?? [];
  const eligible = needsDocuments ? models.filter((model) => model.documents) : models;
  const model =
    eligible.find((entry) => entry.id === selectedModel) ?? eligible.find((entry) => entry.id === catalog.data?.defaultModel) ?? eligible[0];
  return { models, model, needsDocuments, setSelectedModel };
}
