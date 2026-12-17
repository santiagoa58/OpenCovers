import type { Layouts, LayoutSchedule, Service } from "@/lib/api";
import { parseIso, shiftIso, venueMoment } from "@/lib/date";
import { clockOf, minutesOf } from "@/lib/seating-draft";

/*
 * Which layout is on at a moment is for the server to say. What the plan knows on its own is the clock times of a day
 * at which that CAN change: where a schedule's hours begin and end, and where a choice begins and ends. Between two of
 * them the layout is the same, so the server is asked once for each stretch.
 */

const DAY = 24 * 60;

type Hours = Pick<Service, "openStart" | "openEnd" | "days">;

const weekdayOf = (date: string) => parseIso(date).getDay() || 7;
const servicesOn = (services: Hours[], date: string) => services.filter((service) => service.days.includes(weekdayOf(date)));

/** The time of a day to ask which layout is on first: when the first service opens, so a layout for the evening is the one found. */
export function dayTime(services: Hours[], date: string): string {
  return servicesOn(services, date).map((service) => service.openStart).sort()[0] ?? "12:00";
}

/** Where the day of the restaurant ends, in minutes from the midnight it starts at: the next midnight, or later when hours run past it. */
export function dayEnd(services: Hours[], date: string): number {
  const ends = servicesOn(services, date).map(({ openStart, openEnd }) => minutesOf(openEnd) + (openStart >= openEnd ? DAY : 0));
  return Math.max(DAY, ...ends);
}

/** An instant as minutes from the midnight of `date`, in the venue's time. */
function minutesFrom(date: string, iso: string): number {
  const moment = venueMoment(iso);
  const days = Math.round((parseIso(moment.date).getTime() - parseIso(date).getTime()) / (DAY * 60_000));
  return days * DAY + minutesOf(moment.time);
}

/** The date and time a minute of the day is, when it runs past midnight. */
export function clockAt(date: string, minute: number): { date: string; time: string } {
  return { date: shiftIso(date, Math.floor(minute / DAY)), time: clockOf(minute) };
}

const appliesOn = (schedule: LayoutSchedule, date: string) =>
  schedule.days.includes(weekdayOf(date)) && (schedule.from === null || schedule.from <= date) && (schedule.until === null || date <= schedule.until);

/** Where a schedule's hours begin and end on the day, from that day's hours and from the hours of the day before that run past midnight. */
function scheduleMoments(schedule: LayoutSchedule, date: string): number[] {
  const { start, end } = schedule;
  // A schedule of whole days changes where a day of the restaurant does, never inside one.
  if (start === null || end === null) return [];
  const span = [minutesOf(start), minutesOf(end) + (end <= start ? DAY : 0)];
  return [...(appliesOn(schedule, date) ? span : []), ...(appliesOn(schedule, shiftIso(date, -1)) ? span.map((minute) => minute - DAY) : [])];
}

/**
 * The minutes of the day, after the first service opens and before the day ends, at which the layout on can change.
 * Empty when nothing changes inside the day, so the layout asked at the opening is the one of the whole day.
 */
export function changeMoments(view: Pick<Layouts, "schedules" | "choices">, date: string, services: Hours[]): number[] {
  const opens = minutesOf(dayTime(services, date));
  const ends = dayEnd(services, date);
  const choices = view.choices.flatMap((choice) => [choice.startsAt, choice.endsAt]).flatMap((iso) => (iso ? [minutesFrom(date, iso)] : []));
  const all = [...view.schedules.flatMap((schedule) => scheduleMoments(schedule, date)), ...choices];
  return [...new Set(all.filter((minute) => ends > minute && minute > opens))].sort((a, b) => a - b);
}
