import { InlineAlert } from "@/components/inline-alert";
import { useServices } from "@/hooks/use-services";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import type { OnlineBookingForm } from "@/lib/online-booking";

/** Why the server kept online booking off: what the venue still lacks before guests can book. */
export function OnlineBookingIncomplete({ venueId, form }: { venueId: string; form: OnlineBookingForm }) {
  const t = useT();
  const services = useServices(venueId).data?.services ?? [];
  const venueName = useVenues().data?.venues.find((v) => v.id === venueId)?.name;
  const bookable = services.some(
    (s) => (form.services == null || form.services.includes(s.name)) && s.days.some((d) => form.weekdays.includes(d)),
  );
  const missing: string[] = [];
  if (venueName !== undefined && venueName.trim() === "") missing.push(t("onlinebooking.missing.name"));
  if (services.length === 0) missing.push(t("onlinebooking.missing.services"));
  else if (!bookable) missing.push(t("onlinebooking.missing.bookable"));
  if (missing.length === 0) missing.push(t("onlinebooking.missing.generic"));
  return (
    <InlineAlert title={t("onlinebooking.incomplete")}>
      <ul className="list-disc pl-5">
        {missing.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </InlineAlert>
  );
}
