import { useQuery } from "@tanstack/react-query";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { useServices } from "@/hooks/use-services";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { changeKind, isSetup, type ChangeKind, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";
import { setupChange, type SetupChange } from "./setup-changes";

export interface SetupNowChange extends SetupChange {
  /** False until what is set now has been read. */
  ready: boolean;
  error: unknown;
  changesNothing: boolean;
  /** Read what is set now again. */
  again: () => void;
}

/** What the change needs read, as far as the change cares about it. */
interface Source {
  data: unknown;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/** Reads, for one kind of change, what is set now. Each read is off for every other kind. */
function useSetupSources(kind: ChangeKind | undefined, venueId: string) {
  const on = (...kinds: ChangeKind[]) => (kind && kinds.includes(kind) ? venueId : null);
  const services = useServices(on("hoursSave", "hoursRemove"));
  const tables = useTables(on("tableSave", "tablesAdd", "tableRemove"));
  const rules = useVenueConfig(on("bookingRules"));
  const online = useOnlineBooking(on("onlineBooking"));
  const profile = usePublicProfile(on("publicProfile"));
  const members = useQuery({
    queryKey: ["members", venueId],
    queryFn: () => api.listMembers(venueId),
    enabled: Boolean(on("memberRole", "memberRemove")),
  });
  // Another screen may have left any of these in memory, so only the one this change is about says it can be shown.
  const sources: Partial<Record<ChangeKind, Source>> = {
    hoursSave: services,
    hoursRemove: services,
    tableSave: tables,
    tablesAdd: tables,
    tableRemove: tables,
    bookingRules: rules,
    onlineBooking: online,
    publicProfile: profile,
    memberRole: members,
    memberRemove: members,
  };
  const settings = {
    onlineBooking: online.data,
    publicProfile: profile.data,
  } as const;
  return {
    needed: kind ? sources[kind] : undefined,
    data: {
      services: services.data?.services,
      tables: tables.data?.tables,
      members: members.data?.members,
      settings: kind === "onlineBooking" || kind === "publicProfile" ? settings[kind] : rules.data,
    },
  };
}

/** A change to the restaurant against what is set now. */
export function useSetupChange(call: ToolCall): SetupNowChange {
  const t = useT();
  const time = useTimeDisplay();
  const { venueId } = useAssistantSession();
  const kind = isSetup(call) ? changeKind(call) : undefined;
  const { needed, data } = useSetupSources(kind, venueId);
  const change = setupChange(call, data, { t, time });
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
