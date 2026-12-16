import { useTimeDisplay } from "@/lib/time-format";

/** A time written the way the person chose, for tests to read back. */
export function SampleClock() {
  const formatTime = useTimeDisplay();
  return <output data-testid="sample-time">{formatTime("16:45")}</output>;
}
