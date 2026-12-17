import { type Box, boxOf, type Placed } from "./table-places";
import { addDays, isoWeekday, localDateTime, serviceWindow, toTime, toTimestamp } from "./time";

/**
 * Which floor layout is on, and which tables it offers (ADR-0032). Pure: it works on a `LayoutBook` read once, so a
 * grid of times is judged without asking the database again.
 */

/** What a layout changes of the normal floor plan. Never a copy of it. */
export interface LayoutChanges {
  closed: string[];
  /** Extra tables it puts out. They exist in layouts only. */
  extra: string[];
  joins: { tables: string[]; seats: number }[];
  moved: { id: string; x: number; y: number; rotation: number }[];
}
export const NO_CHANGES: LayoutChanges = { closed: [], extra: [], joins: [], moved: [] };

export interface RoomTable {
  id: string;
  name: string;
  seats: number;
  zone: string;
  /** An extra table: in the room only while a layout puts it out. */
  layoutOnly: boolean;
  /** Where it stands on the normal floor plan. Left out when nothing is known of it. */
  place?: Placed;
}

export interface Layout {
  id: string;
  name: string;
  changes: LayoutChanges;
}

/** When a layout applies by itself. Dates are inclusive. Without `start` and `end` it applies to whole days. */
export interface LayoutSchedule {
  id: string;
  layoutId: string;
  from: string | null;
  until: string | null;
  days: number[];
  start: string | null;
  end: string | null;
}

/** A layout someone chose for a stretch of time. Without a layout and changes it is the normal floor plan. */
export interface LayoutChoice {
  id: string;
  layoutId: string | null;
  /** Changes made just for that time. `layoutId` is then the layout they started from. */
  changes: LayoutChanges | null;
  startsAt: Date;
  /** Null until someone changes it. */
  endsAt: Date | null;
  by: string;
  madeAt: Date;
}

export interface Hours {
  openStart: string;
  openEnd: string;
  days: number[];
}

export interface LayoutBook {
  tables: RoomTable[];
  layouts: Layout[];
  /** The first that applies wins. */
  schedules: LayoutSchedule[];
  choices: LayoutChoice[];
  services: Hours[];
  timezone: string;
}

/** What a party can be given as one table: a table, or a join. */
export interface Unit {
  id: string;
  members: string[];
  name: string;
  seats: number;
  zone: string;
  /** Where its tables stand under the layout, when that is known. */
  boxes?: Box[];
}

export interface LayoutOn {
  layoutId: string | null;
  changes: LayoutChanges;
  reason: "choice" | "schedule" | "normal";
  choiceId?: string;
  scheduleId?: string;
  startsAt: Date | null;
  endsAt: Date | null;
}

export interface Unavailable {
  id: string;
  reason: "closed" | "joined";
  /** The other tables of the join. */
  with?: string[];
  until: Date | null;
}

interface Span {
  start: Date;
  end: Date;
}

const EVERY_DAY = 7;
const NORMAL: LayoutOn = { layoutId: null, changes: NO_CHANGES, reason: "normal", startsAt: null, endsAt: null };

/** Minutes after midnight of the day after `date` at which its last opening hours close, 0 when none pass midnight. */
function runsOver(services: Hours[], date: string): number {
  const ends = services
    .filter((service) => service.days.includes(isoWeekday(date)))
    .map((service) => serviceWindow(service.openStart, service.openEnd).end - 24 * 60);
  return Math.max(0, ...ends);
}

/** A day of the restaurant: it lasts until its last opening hours close, also when that is after midnight. */
export function dayBounds(services: Hours[], date: string, timezone: string): Span {
  const at = (day: string, minutes: number) => toTimestamp(day, toTime(minutes), timezone);
  return { start: at(date, runsOver(services, addDays(date, -1))), end: at(addDays(date, 1), runsOver(services, date)) };
}

/** The day of the restaurant that `at` falls in. */
export function dayOf(services: Hours[], at: Date, timezone: string): string {
  const { date } = localDateTime(at, timezone);
  return at < dayBounds(services, date, timezone).start ? addDays(date, -1) : date;
}

/** The moment as a time of the day of the restaurant that `at` is in. Null when that day ends first, so a time of day alone would mislead. */
export function withinDay(services: Hours[], moment: Date | null, at: Date, timezone: string): Date | null {
  return moment && moment < dayBounds(services, dayOf(services, at, timezone), timezone).end ? moment : null;
}

/** From one time to another on a date. An end at or before the start is the next day's. */
export function hoursOn(date: string, start: string, end: string, timezone: string): Span {
  return { start: toTimestamp(date, start, timezone), end: toTimestamp(end <= start ? addDays(date, 1) : date, end, timezone) };
}

/** The span a schedule covers on a date it applies to: its own hours, or the whole service day without them. */
function scheduleSpan(schedule: LayoutSchedule, date: string, services: Hours[], timezone: string): Span {
  if (schedule.start !== null && schedule.end !== null) return hoursOn(date, schedule.start, schedule.end, timezone);
  return dayBounds(services, date, timezone);
}

/** The changes without what is no longer in the room. A join keeps the tables that are left while there are two. */
export function tidyChanges(changes: LayoutChanges, tables: RoomTable[]): LayoutChanges {
  const byId = new Map(tables.map((table) => [table.id, table]));
  const there = (id: string) => byId.has(id);
  return {
    closed: changes.closed.filter(there),
    extra: changes.extra.filter((id) => byId.get(id)?.layoutOnly),
    joins: changes.joins.flatMap((join) => {
      const left = join.tables.filter(there);
      if (left.length === join.tables.length) return [join];
      if (left.length < 2) return [];
      return [{ tables: left, seats: Math.min(join.seats, left.reduce((sum, id) => sum + (byId.get(id)?.seats ?? 0), 0)) }];
    }),
    moved: changes.moved.filter((place) => there(place.id)),
  };
}

/** The tables and joins of a room under these changes. */
/** Where a table stands under the changes: moved there by the layout, or where the floor plan has it. */
function boxUnder(table: RoomTable, moved: LayoutChanges["moved"]): Box[] {
  if (!table.place) return [];
  const to = moved.find((place) => place.id === table.id);
  return [boxOf(to ? { ...table.place, x: to.x, y: to.y, rotation: to.rotation } : table.place)];
}

export function unitsOf(tables: RoomTable[], changes: LayoutChanges): Unit[] {
  const { closed, extra, joins, moved } = tidyChanges(changes, tables);
  const open = new Map(tables.filter((table) => !closed.includes(table.id) && (!table.layoutOnly || extra.includes(table.id))).map((table) => [table.id, table]));
  const joined = joins
    .filter((join) => join.tables.every((id) => open.has(id)))
    .map((join): Unit => {
      const members = join.tables.flatMap((id) => open.get(id) ?? []);
      const zones = new Set(members.map((table) => table.zone));
      return {
        id: [...join.tables].sort().join("+"),
        members: [...join.tables].sort(),
        name: members.map((table) => table.name).join("+"),
        seats: join.seats,
        // A join across zones is in neither of them.
        zone: zones.size === 1 ? members[0].zone : "",
        boxes: members.flatMap((table) => boxUnder(table, moved)),
      };
    });
  const within = new Set(joined.flatMap((unit) => unit.members));
  return [
    ...[...open.values()]
      .filter((table) => !within.has(table.id))
      .map((table): Unit => ({ id: table.id, members: [table.id], name: table.name, seats: table.seats, zone: table.zone, boxes: boxUnder(table, moved) })),
    ...joined,
  ];
}

/** The seats `tableIds` have together, or null when they are not whole tables and joins of `units`. */
export function seatsOf(units: Unit[], tableIds: readonly string[]): number | null {
  const whole = units.filter((unit) => unit.members.every((id) => tableIds.includes(id)));
  const covered = new Set(whole.flatMap((unit) => unit.members));
  return tableIds.every((id) => covered.has(id)) ? whole.reduce((sum, unit) => sum + unit.seats, 0) : null;
}

export class LayoutRoom {
  private readonly layouts: Map<string, Layout>;
  private readonly windows = new Map<string, Span | null>();
  private readonly units = new Map<LayoutChanges, Unit[]>();
  private readonly fixed: boolean;

  constructor(readonly book: LayoutBook) {
    this.layouts = new Map(book.layouts.map((layout) => [layout.id, layout]));
    this.fixed = book.schedules.length === 0 && book.choices.length === 0;
  }

  /** The layout that is on at `at`: a choice with an end, then one without, then a schedule, then the normal plan. */
  at(at: Date): LayoutOn {
    return this.among(this.book.choices, at);
  }

  /** The layout that would be on at `at` if nobody had made the choice. */
  without(choiceId: string, at: Date): LayoutOn {
    return this.among(this.book.choices.filter((choice) => choice.id !== choiceId), at);
  }

  private among(choices: LayoutChoice[], at: Date): LayoutOn {
    if (this.fixed) return NORMAL;
    const chosen = choices
      .filter((choice) => choice.startsAt <= at && (choice.endsAt === null || choice.endsAt > at))
      .sort((a, b) => Number(a.endsAt === null) - Number(b.endsAt === null) || b.madeAt.getTime() - a.madeAt.getTime())[0];
    if (chosen) {
      return {
        layoutId: chosen.layoutId,
        changes: chosen.changes ?? this.changesOf(chosen.layoutId),
        reason: "choice",
        choiceId: chosen.id,
        startsAt: chosen.startsAt,
        endsAt: chosen.endsAt,
      };
    }
    for (const schedule of this.book.schedules) {
      const span = this.datesAround(at, at).map((date) => this.windowOn(schedule, date)).find((s) => s !== null && s.start <= at && at < s.end);
      if (!span) continue;
      return {
        layoutId: schedule.layoutId,
        changes: this.changesOf(schedule.layoutId),
        reason: "schedule",
        scheduleId: schedule.id,
        startsAt: span.start,
        endsAt: this.runEnd(schedule, span),
      };
    }
    return NORMAL;
  }

  /** The layouts between two moments, in order, each with the moment it takes over. */
  during(startsAt: Date, endsAt: Date): { from: Date; on: LayoutOn }[] {
    if (this.fixed) return [{ from: startsAt, on: NORMAL }];
    const inside = (moment: Date | null | undefined): moment is Date => !!moment && moment > startsAt && moment < endsAt;
    const dates = this.datesAround(startsAt, endsAt);
    const moments = [
      ...this.book.choices.flatMap((choice) => [choice.startsAt, choice.endsAt]),
      ...this.book.schedules.flatMap((schedule) => dates.flatMap((date) => {
        const span = this.windowOn(schedule, date);
        return span ? [span.start, span.end] : [];
      })),
    ].filter(inside);
    const starts = [...new Set([startsAt, ...moments].map((moment) => moment.getTime()))].sort((a, b) => a - b);
    return starts.map((ms) => ({ from: new Date(ms), on: this.at(new Date(ms)) }));
  }

  /** What a visit can be given: the tables and joins that are there for all of it, with the fewest seats they have. */
  unitsDuring(startsAt: Date, endsAt: Date): Unit[] {
    const [first, ...others] = [...new Set(this.during(startsAt, endsAt).map(({ on }) => on.changes))].map((changes) => this.unitsWith(changes));
    return others.reduce((kept, units) => {
      const seats = new Map(units.map((unit) => [unit.id, unit.seats]));
      return kept.flatMap((unit) => {
        const fewest = seats.get(unit.id);
        return fewest === undefined ? [] : [{ ...unit, seats: Math.min(unit.seats, fewest) }];
      });
    }, first);
  }

  /** The seats `tableIds` have for all of a visit, or null when at some moment they are not whole tables and joins. */
  seatsDuring(tableIds: readonly string[], startsAt: Date, endsAt: Date): number | null {
    return this.during(startsAt, endsAt)
      .map(({ on }) => seatsOf(this.unitsWith(on.changes), tableIds))
      .reduce((least, seats) => (least === null || seats === null ? null : Math.min(least, seats)));
  }

  /** Which of `tableIds` a visit cannot have because of the layout, and why. Tables that do not exist are left out. */
  whyUnavailable(tableIds: readonly string[], startsAt: Date, endsAt: Date): Unavailable[] {
    const known = new Set(this.book.tables.map((table) => table.id));
    const found = new Map<string, Unavailable>();
    for (const { on } of this.during(startsAt, endsAt)) {
      const unitOf = new Map(this.unitsWith(on.changes).flatMap((unit) => unit.members.map((id) => [id, unit] as const)));
      for (const id of tableIds) {
        if (found.has(id) || !known.has(id)) continue;
        const unit = unitOf.get(id);
        if (!unit) found.set(id, { id, reason: "closed", until: on.endsAt });
        else if (!unit.members.every((member) => tableIds.includes(member))) {
          found.set(id, { id, reason: "joined", with: unit.members.filter((member) => member !== id), until: on.endsAt });
        }
      }
    }
    return [...found.values()];
  }

  unitsWith(changes: LayoutChanges): Unit[] {
    const units = this.units.get(changes) ?? unitsOf(this.book.tables, changes);
    this.units.set(changes, units);
    return units;
  }

  private changesOf(layoutId: string | null): LayoutChanges {
    return (layoutId !== null && this.layouts.get(layoutId)?.changes) || NO_CHANGES;
  }

  /** Hours that began the day before may still be running, so it counts too. */
  private datesAround(startsAt: Date, endsAt: Date): string[] {
    const last = localDateTime(endsAt, this.book.timezone).date;
    const dates = [];
    for (let date = addDays(localDateTime(startsAt, this.book.timezone).date, -1); date <= last; date = addDays(date, 1)) dates.push(date);
    return dates;
  }

  private windowOn(schedule: LayoutSchedule, date: string): Span | null {
    const key = `${schedule.id} ${date}`;
    const known = this.windows.get(key);
    if (known !== undefined) return known;
    const applies =
      schedule.days.includes(isoWeekday(date)) && (schedule.from === null || schedule.from <= date) && (schedule.until === null || date <= schedule.until);
    const { services, timezone } = this.book;
    const span = applies ? scheduleSpan(schedule, date, services, timezone) : null;
    this.windows.set(key, span);
    return span;
  }

  /** When a schedule lets go: the end of its hours, or of the last of the whole days it covers in a row. */
  private runEnd(schedule: LayoutSchedule, span: Span): Date | null {
    if (schedule.start !== null) return span.end;
    const { services, timezone } = this.book;
    if (schedule.days.length === EVERY_DAY) return schedule.until === null ? null : dayBounds(services, schedule.until, timezone).end;
    let end = span.end;
    for (let date = dayOf(services, span.end, timezone); ; date = addDays(date, 1)) {
      const next = this.windowOn(schedule, date);
      if (!next) return end;
      end = next.end;
    }
  }
}
