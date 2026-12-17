import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { appRequests, sentRows, targetWords, type AppRequest } from "./app-change-rows";
import { Row } from "./change-rows";
import { text, type ToolCall } from "./changes";

/** A longer list starts with its first few, so the buttons of the card stay on a phone's screen. */
const SHOWN = 5;

/** Exactly what one request sends: each value under the name the app gives it. */
function Sent({ request }: { request: AppRequest }) {
  const t = useT();
  const rows = sentRows(request.body, t);
  if (rows.length === 0) return null;
  return (
    <dl className="mt-1 space-y-1">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap gap-x-2">
          <dt className="break-all text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 font-medium break-words">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Every request of a change that makes several, the first few in view and the rest one tap away. */
function Requests({ requests }: { requests: AppRequest[] }) {
  const t = useT();
  const [all, setAll] = useState(false);
  // One more line takes no more room than the button that would hide it.
  const long = requests.length > SHOWN + 1;
  return (
    <>
      <p className="mt-2.5 text-xs text-muted-foreground">{t("assistant.card.appMany", { count: requests.length })}</p>
      <ol aria-label={t("assistant.card.list")} className="divide-y">
        {(long && !all ? requests.slice(0, SHOWN) : requests).map((request) => (
          <li key={request.place} className="py-1.5">
            <p className="font-medium break-words">
              {request.method === "DELETE" ? t("assistant.card.appRemoves", { what: targetWords(request.path) }) : targetWords(request.path)}
            </p>
            <Sent request={request} />
          </li>
        ))}
      </ol>
      {long && (
        <Button size="sm" variant="ghost" className="-ml-2 min-h-11 sm:min-h-8" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("assistant.card.showFewer") : t("assistant.card.appShowAll", { count: requests.length })}
        </Button>
      )}
    </>
  );
}

/**
 * A change made through the app's general tool: the assistant's sentence, then exactly what will be sent, so the
 * person approves what really happens. One request, or every request of a change that makes several.
 */
export function AppChangeDetails({ call }: { call: ToolCall }) {
  const t = useT();
  const requests = appRequests(call.input);
  const [only] = requests;
  return (
    <>
      {text(call.input.summary) && <p>{text(call.input.summary)}</p>}
      {requests.length === 1 && only ? (
        <>
          <dl className="mt-2.5 space-y-1.5">
            <Row label={t("assistant.field.where")}>{targetWords(only.path)}</Row>
          </dl>
          {sentRows(only.body, t).length > 0 && <p className="mt-2.5 text-xs text-muted-foreground">{t("assistant.card.appSaves")}</p>}
          <Sent request={only} />
        </>
      ) : (
        <Requests requests={requests} />
      )}
      <p className="mt-2.5 text-xs text-muted-foreground">{t("assistant.card.appNoUndo")}</p>
    </>
  );
}
