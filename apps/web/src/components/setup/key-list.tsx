import { KeyRoundIcon, Trash2Icon } from "lucide-react";
import { useT } from "@/i18n";
import { LoadError } from "@/components/load-error";
import { Pill, type PillTone } from "@/components/pill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenueKeys } from "@/hooks/use-venue-keys";
import type { ApiKey, Role } from "@/lib/api";

const ROLE_TONE: Record<Role, PillTone> = { admin: "warning", write: "info", read: "muted" };
const ROLE_KEY = { admin: "common.role.admin", write: "common.role.write", read: "common.role.read" } as const;

function KeyRow({ apiKey, onRevoke }: { apiKey: ApiKey; onRevoke: (key: ApiKey) => void }) {
  const t = useT();
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <KeyRoundIcon className="size-4" />
        </span>
        <span className="truncate font-medium">{apiKey.principal}</span>
      </div>
      <div className="flex items-center gap-2">
        <Pill tone={ROLE_TONE[apiKey.role] ?? "muted"}>{ROLE_KEY[apiKey.role] ? t(ROLE_KEY[apiKey.role]) : apiKey.role}</Pill>
        <Button variant="ghost" size="icon" aria-label={t("setup.keys.revokeLabel", { name: apiKey.principal })} onClick={() => onRevoke(apiKey)}>
          <Trash2Icon className="size-4" />
        </Button>
      </div>
    </li>
  );
}

/** The keys of a venue, or what stands in for them while they load, fail to load, or do not exist yet. */
export function KeyList({ venueId, onRevoke }: { venueId: string; onRevoke: (key: ApiKey) => void }) {
  const t = useT();
  const { data, isPending, isError, error, isRefetching, refetch } = useVenueKeys(venueId);
  const keys = data?.keys ?? [];

  if (isPending) return <Skeleton className="h-24 w-full" />;
  if (isError && !data) {
    return <LoadError compact what={t("setup.keys.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
  }
  if (keys.length === 0) {
    return (
      <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <KeyRoundIcon className="size-4" /> {t("setup.keys.empty")}
      </div>
    );
  }
  return (
    <ul className="-my-2 divide-y">
      {keys.map((k) => (
        <KeyRow key={k.hash} apiKey={k} onRevoke={onRevoke} />
      ))}
    </ul>
  );
}
