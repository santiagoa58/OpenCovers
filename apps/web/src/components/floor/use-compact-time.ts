import { useUiStore } from "@/stores/ui-store";

/** A clock time small enough for a table top: 20:30, or 8:30 where the app shows twelve-hour times. */
export function useCompactTime(): (time: string) => string {
  const format = useUiStore((state) => state.timeFormat);
  return (time) => {
    if (format === "24h") return time;
    const [hours, minutes] = time.split(":");
    return `${Number(hours) % 12 || 12}:${minutes}`;
  };
}
