import { useQuery } from "@tanstack/react-query";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { useServices } from "@/hooks/use-services";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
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
  memberRemove: "assistant.card.memberRemoveNote",
};

/** A change to the restaurant against what is set now. `ready` is false until that has been read. */
export function useSetupChange(call: ToolCall): SetupChange & { ready: boolean; error: unknown; changesNothing: boolean } {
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
  const read = [services, tables, rules, online, profile, members];
  const change = setupChange(
    call,
    {
      services: services.data?.services,
      tables: tables.data?.tables,
      members: members.data?.members,
      settings: rules.data ?? online.data ?? profile.data,
    },
    { t, time },
  );
  const ready = !kind || read.some((query) => query.data !== undefined);
  const removes = kind === "hoursRemove" || kind === "tableRemove" || kind === "memberRemove";
  return {
    ...change,
    ready,
    error: ready ? null : read.find((query) => query.isError)?.error,
    changesNothing: Boolean(kind) && ready && !removes && change.rows.length === 0,
  };
}

/** What a change to the restaurant would do: what it is about, and each setting before and after. */
export function SetupDetails({ call, change }: { call: ToolCall; change: ReturnType<typeof useSetupChange> }) {
  const t = useT();
  const note = NOTE[changeKind(call)];
  return (
    <>
      {change.subject && <p className="font-medium break-words">{change.subject}</p>}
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
        note && <p className="mt-2 text-xs text-muted-foreground">{t(note)}</p>
      )}
    </>
  );
}
