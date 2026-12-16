import type { ReactNode } from "react";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenueConfig } from "@/hooks/use-venue-config";
import type { VenueConfig } from "@/lib/api";

/**
 * Shows the settings of a venue to the form inside once they have loaded: a placeholder while they load, and the
 * error with a retry when they could not be read. The form is only drawn with data, so its fields never start empty.
 */
export function ConfigGate({ venueId, what, children }: { venueId: string; what: string; children: (config: VenueConfig) => ReactNode }) {
  const { data, isPending, error, isRefetching, refetch } = useVenueConfig(venueId);
  if (isPending) return <Skeleton className="h-24 w-full" />;
  if (!data) return <LoadError compact what={what} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
  return <>{children(data)}</>;
}
