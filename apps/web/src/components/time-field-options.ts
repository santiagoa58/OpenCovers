/** A named run of times, such as one service. `note` follows a time in the list ("full"). */
export interface TimeOptionGroup {
  label?: string;
  times: { value: string; note?: string }[];
}

/** Every `step` minutes of the day, as one group. */
export function everyMinutes(step: number): TimeOptionGroup[] {
  const size = Math.max(1, Math.floor(step));
  const times: { value: string }[] = [];
  for (let minute = 0; minute < 24 * 60; minute += size) {
    times.push({ value: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}` });
  }
  return [{ times }];
}
