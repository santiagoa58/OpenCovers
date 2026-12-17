import { useEffect, useState } from "react";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";

/** The form opened from the live floor, whose clock moves on while it is open: `tick.current()` moves it a minute. */
export function LiveFloor({ tick }: { tick: { current: () => void } }) {
  const [time, setTime] = useState("20:30");
  useEffect(() => {
    tick.current = () => setTime("20:31");
  }, [tick]);
  return <NewReservationDialog venueId="v1" date="2026-11-20" time={time} partySize={2} open onOpenChange={() => {}} />;
}
