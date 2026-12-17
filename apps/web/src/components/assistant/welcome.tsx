import { SparklesIcon } from "lucide-react";
import { useT, type MessageKey } from "@/i18n";
import { useAssistantSession } from "./session";

const SUGGESTIONS: MessageKey[] = ["assistant.suggestion.arrivals", "assistant.suggestion.week", "assistant.suggestion.book"];

/** What the conversation shows before anything is said: what the assistant is for, and questions to start with. */
export function Welcome({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  const t = useT();
  const { role } = useAssistantSession();
  // The last one shows what this person may ask for beyond looking things up.
  const suggestions: MessageKey[] = [...SUGGESTIONS, role === "admin" ? "assistant.suggestion.close" : "assistant.suggestion.move"];
  return (
    <div className="flex flex-1 flex-col justify-center gap-5 py-6">
      <div className="animate-enter space-y-2 text-center">
        <span aria-hidden="true" className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <SparklesIcon className="size-5" />
        </span>
        <p className="text-lg font-semibold">{t("assistant.empty.title")}</p>
        <p className="mx-auto max-w-[19rem] text-sm text-muted-foreground">{t("assistant.empty.description")}</p>
      </div>
      <ul className="space-y-2">
        {suggestions.map((key, index) => (
          // One after the other, so the list reads as offered and not as dropped in.
          <li key={key} className="animate-enter" style={{ animationDelay: `${(index + 1) * 60}ms` }}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(t(key))}
              className="w-full rounded-xl border bg-card px-3.5 py-2.5 text-left text-sm shadow-xs press press-soft outline-none hover:border-ring/50 hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {t(key)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
