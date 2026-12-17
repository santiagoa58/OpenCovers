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

const DAY = 24 * 60;
const toMinute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Opening hours as the time list needs them: when they start and end. */
export type HoursWindow = { openStart: string; openEnd: string };

/**
 * Every `step` minutes from an hour before the first opening hours of the day to an hour after the last, as one group:
 * the times a host means. A day without hours gives nothing, and the field then lists the whole day.
 */
export function aroundHours(step: number, hours: HoursWindow[]): TimeOptionGroup[] {
  const size = Math.max(1, Math.floor(step));
  const windows = hours
    .map(({ openStart, openEnd }) => {
      const start = toMinute(openStart);
      const end = toMinute(openEnd) <= start ? toMinute(openEnd) + DAY : toMinute(openEnd);
      return { from: Math.max(0, start - 60), to: end + 60 };
    })
    .sort((a, b) => a.from - b.from);
  if (windows.length === 0) return [];
  const from = Math.ceil(windows[0].from / size) * size;
  const to = Math.min(Math.max(...windows.map((w) => w.to)), from + DAY - size);
  const times: { value: string }[] = [];
  for (let minute = from; minute <= to; minute += size) times.push({ value: clock(minute % DAY) });
  return [{ times }];
}

/** The opening hours that open on a date (`YYYY-MM-DD`), by their weekday. */
export function hoursOn<T extends HoursWindow & { days: number[] }>(services: T[] | undefined, date: string): HoursWindow[] {
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(y, m - 1, d).getDay() || 7;
  return (services ?? []).filter((service) => service.days.includes(weekday));
}
