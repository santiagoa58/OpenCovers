import { lazy, Suspense, useEffect, useState } from "react";
import { useAssistantStore } from "@/stores/assistant-store";

const AssistantDock = lazy(() => import("./assistant-dock").then((module) => ({ default: module.AssistantDock })));

/**
 * The assistant, fetched the first time someone opens it. Its chat library is a large part of the app's code, and
 * most visits, on a phone above all, never open it. Once loaded it stays mounted, so closing the panel keeps the
 * conversation.
 */
export function LazyAssistantDock() {
  const open = useAssistantStore((state) => state.open);
  const [wanted, setWanted] = useState(open);
  useEffect(() => {
    if (open) setWanted(true);
  }, [open]);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <AssistantDock />
    </Suspense>
  );
}
