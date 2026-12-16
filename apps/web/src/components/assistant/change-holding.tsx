import { useEffect, useState } from "react";
import { LoaderCircleIcon, Undo2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { undoWindow } from "@/lib/deferred";
import { ChangeRecord } from "./change-record";
import { changeTitle, type ToolCall } from "./changes";
import { heldWords } from "./held";
import { useAssistantSession } from "./session";

/**
 * A change with no way back that the person applied, in the few seconds before it is sent. Nothing has happened yet, so Undo here
 * simply brings the two buttons back.
 */
export function Holding({ call }: { call: ToolCall }) {
  const t = useT();
  const { before, release } = useAssistantSession();
  const who = before[call.id]?.guest.name;
  // The bar under the card empties over the window, so the person sees how long Undo stays.
  const [draining, setDraining] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDraining(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ChangeRecord
      tone="danger"
      icon={LoaderCircleIcon}
      spin
      status={heldWords(call).status}
      title={changeTitle(call)}
      who={who}
      note={heldWords(call).note}
      action={
        <Button variant="outline" size="sm" onClick={() => release(call.id)}>
          <Undo2Icon aria-hidden="true" />
          {t("assistant.undo")}
        </Button>
      }
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-destructive/70 motion-reduce:hidden"
        style={{ transform: draining ? "scaleX(0)" : "scaleX(1)", transition: `transform ${undoWindow()}ms linear` }}
      />
    </ChangeRecord>
  );
}
