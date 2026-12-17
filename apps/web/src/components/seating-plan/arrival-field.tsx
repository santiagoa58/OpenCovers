import { timeOptions } from "@/components/reservation/time-options";
import { TimeField } from "@/components/time-field";
import { useAvailability } from "@/hooks/use-availability";
import { useVenueConfig } from "@/hooks/use-venue-config";
import type { Availability } from "@/lib/api";

/** The arrival times the restaurant opens for on this day. Whether the room is full then is the plan's to say, not the list's. */
export function ArrivalField({
  id,
  label,
  venueId,
  date,
  value,
  onChange,
  className = "sm:w-48",
}: {
  id: string;
  label: string;
  venueId: string;
  date: string;
  value: string;
  onChange: (time: string) => void;
  className?: string;
}) {
  const { data } = useAvailability(venueId, date, 1);
  const { data: config } = useVenueConfig(venueId);
  const open: Availability = Object.fromEntries(
    Object.entries(data?.availability ?? {}).map(([service, slots]) => [service, slots.map((slot) => ({ ...slot, available: true }))]),
  );
  const options = timeOptions(open, "");
  return (
    <TimeField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={options.length ? options : undefined}
      step={config?.slotIntervalMinutes || 15}
      className={className}
    />
  );
}
