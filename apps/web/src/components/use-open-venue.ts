import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useVenues } from "@/hooks/use-venues";
import { setVenueTimezone, todayIso } from "@/lib/date";
import { forgetVenue } from "@/lib/forget";
import { useSeatingStore } from "@/stores/seating-store";
import { useUiStore } from "@/stores/ui-store";

/** The person's restaurants, and the one that is open: picked, kept in step with the venue's clock, and switched cleanly. */
export function useOpenVenue() {
  const venuesQuery = useVenues();
  const venueId = useUiStore((s) => s.venueId);
  const setVenue = useUiStore((s) => s.setVenue);
  const venues = venuesQuery.data?.venues ?? [];
  // The restaurant this browser remembers may not be one of this person's (someone else used the device, or they
  // were removed from it). No screen is opened on it: the effect below picks one of theirs.
  const venue = venues.find((v) => v.id === venueId);
  const openVenueId = venue?.id ?? null;
  const timezone = venue?.timezone;
  // Said while rendering, before any screen below names a day: "today" is the venue's day, not this device's.
  setVenueTimezone(timezone);
  useEffect(() => () => setVenueTimezone(undefined), []);
  // Unfinished plans whose day is over by the venue's clock, or that nobody came back to, are not kept on the device.
  const today = todayIso();
  useEffect(() => {
    if (timezone && openVenueId) useSeatingStore.getState().sweep(openVenueId, today);
  }, [timezone, openVenueId, today]);

  useEffect(() => {
    if (
      venues.length > 0 &&
      (!venueId || !venues.some((v) => v.id === venueId))
    ) {
      setVenue(venues[0].id);
    }
  }, [venues, venueId, setVenue]);

  // Another restaurant was picked: what was read of the one before is dropped, so coming back reads it fresh.
  const queryClient = useQueryClient();
  const lastVenue = useRef(openVenueId);
  useEffect(() => {
    const left = lastVenue.current;
    lastVenue.current = openVenueId;
    if (left && openVenueId && left !== openVenueId) forgetVenue(queryClient, left);
  }, [openVenueId, queryClient]);

  return { venuesQuery, venues, venue, openVenueId, role: venue?.role, timezone };
}
