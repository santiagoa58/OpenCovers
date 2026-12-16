import { useQuery } from "@tanstack/react-query";
import { Pill } from "@/components/pill";
import { useT, type MessageKey } from "@/i18n";
import { api } from "@/lib/api";
import { Row, Shift } from "./change-rows";
import { changeKind, type ChangeKind, type ToolCall } from "./changes";
import type { SetupNowChange } from "./use-setup-change";

const NOTE: Partial<Record<ChangeKind, MessageKey>> = {
  hoursRemove: "assistant.card.hoursRemoveNote",
  bookingRules: "setup.venue.saveHint",
};

/** What a change to the restaurant would do: what it is about, and each setting before and after. */
export function SetupDetails({ call, change }: { call: ToolCall; change: SetupNowChange }) {
  const t = useT();
  const { member } = change;
  const me = useQuery({ queryKey: ["account"], queryFn: () => api.getAccount(), enabled: Boolean(member) }).data?.account.userId;
  const key = NOTE[changeKind(call)];
  const leaves = changeKind(call) === "memberRemove";
  const note = member && leaves ? t("team.remove.description", { email: member.email }) : key && t(key);
  return (
    <>
      {change.subject && (
        <p className="flex flex-wrap items-center gap-x-2 font-medium">
          <span className="min-w-0 break-words">{change.subject}</span>
          {member && member.userId === me && <Pill tone="muted">{t("team.members.you")}</Pill>}
        </p>
      )}
      {change.when && <p className="mt-0.5 text-sm text-muted-foreground">{change.when}</p>}
      {/* Two people may have the same name. The address stays on this device: the assistant is never told it. */}
      {member && !leaves && <p className="text-xs break-all text-muted-foreground">{member.email}</p>}
      {change.rows.length > 0 && (
        <dl className={change.subject ? "mt-2 space-y-2" : "space-y-2"}>
          {change.rows.map(({ label, before, after }) => (
            <Row key={label} label={label} stacked>
              {before === undefined ? (
                <span className="font-semibold">{after}</span>
              ) : (
                <Shift before={before} after={after} spoken={t("assistant.card.becomes", { before, after })} />
              )}
            </Row>
          ))}
        </dl>
      )}
      {change.changesNothing ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.nothingChanges")}</p>
      ) : (
        note && !change.blocked && <p className="mt-2 text-xs text-muted-foreground">{note}</p>
      )}
    </>
  );
}
