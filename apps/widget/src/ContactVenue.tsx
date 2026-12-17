import type { PublicVenue } from "./api";
import type { Translate } from "./messages";

/** What a phone dials: the digits and a leading plus, without the spaces and brackets a venue writes them with. */
const dialHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

// A stand-in for the phone inside the translated sentence, so the whole sentence is translated and the link sits
// where the language puts the number. It never reaches the screen.
const SLOT = "\u0000";

/**
 * How the guest reaches the restaurant: the phone as a link to dial when the venue has one, else its address when the
 * public profile shows one, else the plain request to get in touch.
 */
export function ContactVenue({ t, venue }: { t: Translate; venue: Pick<PublicVenue, "phone" | "address"> }) {
  if (venue.phone) {
    const [before, after] = t("manage.callPhone", { phone: SLOT }).split(SLOT);
    return (
      <>
        {before}
        <a href={dialHref(venue.phone)} className="whitespace-nowrap font-medium underline">
          {venue.phone}
        </a>
        {after}
      </>
    );
  }
  return <>{venue.address ? t("manage.callAddress", { address: venue.address }) : t("manage.call")}</>;
}
