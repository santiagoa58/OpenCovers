import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import type { Refusal, RefusalFix } from "./refusal";

/** A booking that was not made, inside the form: what stopped it, with a button for each way out. */
export function RefusalAlert({
  refusal,
  labels,
  onFix,
}: {
  refusal: Refusal;
  labels: Partial<Record<RefusalFix, string>>;
  onFix: (way: RefusalFix) => void;
}) {
  return (
    <InlineAlert
      tone={refusal.tone}
      reveal={refusal}
      title={refusal.title}
      action={
        refusal.fixes.length > 0 &&
        refusal.fixes.map((way, index) => (
          <Button key={way} type="button" size="sm" variant={index === 0 ? "default" : "outline"} className="min-h-11 sm:min-h-0" onClick={() => onFix(way)}>
            {labels[way]}
          </Button>
        ))
      }
    >
      {refusal.reason}
    </InlineAlert>
  );
}
