import { hoursOn } from "@/components/time-field-options";
import { TimeField } from "@/components/time-field";
import { useServices } from "@/hooks/use-services";
import { useVenueConfig } from "@/hooks/use-venue-config";

/**
 * Any arrival time of the day. The list keeps to the hours around the opening hours, as when a reservation is edited, and
 * its last choice opens the whole day: staff may seat a party outside the hours guests book online (ADR-0033). Whether the
 * room is full then is the plan's to say, not the list's.
 */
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
  const { data: services } = useServices(venueId);
  const { data: config } = useVenueConfig(venueId);
  return (
    <TimeField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      step={config?.slotIntervalMinutes || 15}
      hours={hoursOn(services?.services, date)}
      className={className}
    />
  );
}
