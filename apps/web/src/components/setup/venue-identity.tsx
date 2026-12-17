import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import { ANCHOR } from "./form-anchor";

/** The restaurant's name and time zone, to read: they are chosen when the restaurant is created and not changed here. */
export function VenueIdentity({ venueId }: { venueId: string }) {
  const t = useT();
  const venue = useVenues().data?.venues.find((v) => v.id === venueId);
  if (!venue) return null;
  return (
    <Card id="settings-identity" className={ANCHOR}>
      <CardHeader>
        <CardTitle>{t("setup.identity.title")}</CardTitle>
        <CardDescription>{t("setup.identity.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("setup.form.name")}</dt>
            <dd className="font-medium break-words">{venue.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("setup.identity.timeZone")}</dt>
            <dd className="font-medium break-words">{venue.timezone}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
