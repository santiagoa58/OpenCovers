import { useQuery } from "@tanstack/react-query";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { useServices } from "@/hooks/use-services";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { Pill } from "@/components/pill";
import { useT, type MessageKey } from "@/i18n";
import { api } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { Row, Shift } from "./change-rows";
import { changeKind, isSetup, type ChangeKind, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";
import { setupChange, type SetupChange } from "./setup-changes";

const NOTE: Partial<Record<ChangeKind, MessageKey>> = {
  hoursRemove: "assistant.card.hoursRemoveNote",
  bookingRules: "setup.venue.saveHint",
};

export interface SetupNowChange extends SetupChange {
  /** False until what is set now has been read. */
  ready: boolean;
  error: unknown;
  changesNothing: boolean;
  /** Read what is set now again. */
  again: () => void;
}

/** A change to the restaurant against what is set now. */
export function useSetupChange(call: ToolCall): SetupNowChange {
  const t = useT();
  const time = useTimeDisplay();
  const { venueId } = useAssistantSession();
  const kind = isSetup(call) ? changeKind(call) : undefined;
  const on = (...kinds: ChangeKind[]) => (kind && kinds.includes(kind) ? venueId : null);
  const services = useServices(on("hoursSave", "hoursRemove"));
  const tables = useTables(on("tableSave", "tableRemove"));
  const rules = useVenueConfig(on("bookingRules"));
  const online = useOnlineBooking(on("onlineBooking"));
  const profile = usePublicProfile(on("publicProfile"));
  const team = on("memberRole", "memberRemove");
  const members = useQuery({ queryKey: ["members", venueId], queryFn: () => api.listMembers(venueId), enabled: Boolean(team) });
  // Another screen may have left any of these in memory, so only the one this change is about says it can be shown.
  const needed =
    on("hoursSave", "hoursRemove") ? services
    : on("tableSave", "tableRemove") ? tables
    : on("bookingRules") ? rules
    : on("onlineBooking") ? online
    : on("publicProfile") ? profile
    : team ? members
    : null;
  const change = setupChange(
    call,
    {
      services: services.data?.services,
      tables: tables.data?.tables,
      members: members.data?.members,
      settings: kind === "onlineBooking" ? online.data : kind === "publicProfile" ? profile.data : rules.data,
    },
    { t, time },
  );
  // What is in memory may be from before the last change: nothing is called missing until it has been read again.
  const ready = !needed || (needed.data !== undefined && !(change.blocked && needed.isFetching));
  const removes = kind === "hoursRemove" || kind === "tableRemove" || kind === "memberRemove";
  return {
    ...change,
    ready,
    blocked: ready ? change.blocked : undefined,
    error: needed?.data === undefined ? (needed?.error ?? null) : null,
    changesNothing: Boolean(kind) && ready && !removes && !change.blocked && change.rows.length === 0,
    again: () => void needed?.refetch(),
  };
}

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
