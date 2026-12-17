import { useT } from "@/i18n";
import { sentRows, targetWords } from "./app-change-rows";
import { Row } from "./change-rows";
import { text, type ToolCall } from "./changes";

/**
 * A change made through the app's general tool: the assistant's sentence, then exactly what will be sent, so the
 * person approves what really happens.
 */
export function AppChangeDetails({ call }: { call: ToolCall }) {
  const t = useT();
  const rows = sentRows(call.input.body, t);
  return (
    <>
      {text(call.input.summary) && <p>{text(call.input.summary)}</p>}
      <dl className="mt-2.5 space-y-1.5">
        <Row label={t("assistant.field.where")}>{targetWords(call.input.path)}</Row>
      </dl>
      {rows.length > 0 && (
        <>
          <p className="mt-2.5 text-xs text-muted-foreground">{t("assistant.card.appSaves")}</p>
          <dl className="mt-1 space-y-1">
            {rows.map((row) => (
              <div key={row.label} className="flex flex-wrap gap-x-2">
                <dt className="break-all text-muted-foreground">{row.label}</dt>
                <dd className="min-w-0 font-medium break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <p className="mt-2.5 text-xs text-muted-foreground">{t("assistant.card.appNoUndo")}</p>
    </>
  );
}
