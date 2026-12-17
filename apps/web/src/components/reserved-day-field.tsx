import { useState } from "react";
import { DateField } from "@/components/ui/date-field";
import { useReservedDays } from "@/hooks/use-reserved-days";

/** A date field of a restaurant: its calendar marks the days that have reservations. */
export function ReservedDayField({ venueId, ...field }: { venueId: string } & Omit<Parameters<typeof DateField>[0], "reserved">) {
  const [month, setMonth] = useState<string | null>(null);
  const days = useReservedDays(venueId, month);
  return <DateField {...field} reserved={{ days, onMonth: setMonth }} />;
}
