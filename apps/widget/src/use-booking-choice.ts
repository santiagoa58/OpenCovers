import { useState } from "react";
import type { PublicConfig } from "./api";
import { hasZoneChoice } from "./zones";

export type Party = number | "more";

/** What the guest picks on the first step besides the date: the party, the time and, when offered, the zone. */
export function useBookingChoice(config: PublicConfig) {
  const [party, setParty] = useState<Party>(Math.min(Math.max(2, config.minPartySize), config.maxPartySize));
  const [time, setTime] = useState("");
  // The chosen public zone; "" is any zone and sends nothing.
  const [zone, setZone] = useState("");
  const zones = hasZoneChoice(config.zones) ? config.zones : [];
  return { party, setParty, time, setTime, zone, setZone, zones };
}

export type Choice = ReturnType<typeof useBookingChoice>;
