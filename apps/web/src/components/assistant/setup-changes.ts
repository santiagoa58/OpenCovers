import type { MessageKey, Translate } from "@/i18n";
import type { Member, Service, Table } from "@/lib/api";
import { shiftIso } from "@/lib/date";
import { formatDays } from "@/lib/weekdays";
import { currentLocale } from "@/i18n";
import { changeKind, record, shortDate, tableId, tablesAsked, text, type ToolCall } from "./changes";
import { areaLines, askedTables, type AskedTable } from "./table-lines";

/**
 * What a change to the restaurant itself would do, in the words of the screens of Settings: one row for each setting
 * that really changes, against what is set now.
 */

/** What is set now, as far as it has been read. */
export interface SetupNow {
  services?: Service[];
  tables?: Table[];
  members?: Member[];
  /** The settings the call is about: the booking rules, online booking or the public profile. */
  settings?: object;
}

export interface SetupRow {
  label: string;
  /** Absent for something new: the value is the whole change. */
  before?: string;
  after: string;
}

export interface SetupChange {
  /** The opening hours, the table or the person it is about. Settings have none. */
  subject?: string;
  /** When opening hours are open, said as the weeks go: "Every Thursday, 4:00 PM–7:00 PM". */
  when?: string;
  /** The person a change to the team is about, as the team has them now. */
  member?: Member;
  rows: SetupRow[];
  /** Why it cannot be applied as things are now. */
  blocked?: MessageKey;
}

interface Words {
  t: Translate;
  time: (value: string) => string;
}
type Show = (value: unknown, words: Words) => string;
type Field = [label: MessageKey, show: Show];
type Fields = Record<string, Field>;

const plain: Show = (value, { t }) => (value === null || value === undefined || value === "" ? t("assistant.value.empty") : String(value));
const clock: Show = (value, { time }) => time(String(value));
const onOff: Show = (value, { t }) => t(value ? "setup.status.on" : "setup.status.off");
const minutes: Show = (value, { t }) => t("dates.elapsed.minutes", { count: Number(value) });
const weekdays: Show = (value) => formatDays((value as number[] | null) ?? undefined);
const orElse =
  (key: MessageKey): Show =>
  (value, words) =>
    value === null || value === undefined ? words.t(key) : plain(value, words);
const listOr =
  (key: MessageKey): Show =>
  (value, { t }) =>
    Array.isArray(value) && value.length ? value.join(", ") : t(key);
const shape: Show = (value, { t }) => t(`setup.table.shape.${String(value)}` as MessageKey);
const role: Show = (value, { t }) => t(`common.role.${String(value)}` as MessageKey);

/** How long a table is held: one time for everyone, or one for each size of party. With no rows it is two hours. */
const turnTimes: Show = (value, words) => {
  const rows = Array.isArray(value) && value.length ? (value as { upTo: number; minutes: number }[]) : [{ upTo: 1, minutes: 120 }];
  if (rows.length === 1) return minutes(rows[0]?.minutes, words);
  return rows
    .map((row, index) => {
      const held = minutes(row.minutes, words);
      return index < rows.length - 1
        ? words.t("assistant.value.upTo", { guests: words.t("common.guests", { count: row.upTo }), held })
        : words.t("assistant.value.from", { guests: words.t("common.guests", { count: (rows[index - 1]?.upTo ?? 0) + 1 }), held });
    })
    .join(", ");
};

const HOURS: Fields = {
  openStart: ["setup.service.opens", clock],
  openEnd: ["setup.service.closes", clock],
  days: ["setup.service.days", weekdays],
  minPartySize: ["onlinebooking.minParty", orElse("setup.policy.noLimit")],
  maxPartySize: ["onlinebooking.maxParty", orElse("setup.policy.noLimit")],
};

const TABLE: Fields = {
  name: ["setup.form.name", plain],
  seats: ["setup.table.seats", plain],
  zone: ["setup.table.zone", plain],
  shape: ["setup.table.shape", shape],
};

const RULES: Fields = {
  slotIntervalMinutes: ["setup.venue.slotInterval", minutes],
  leadTimeMinutes: ["setup.venue.leadTime", minutes],
  lastSeatingOffsetMinutes: ["setup.venue.lastSeating", minutes],
  turnTimes: ["setup.venue.seatingDuration", turnTimes],
  overbookingCeiling: ["setup.venue.ceiling", plain],
  maxAdvanceDays: ["setup.policy.advanceDays", orElse("setup.policy.noLimit")],
  maxActivePerGuestPerDay: ["setup.policy.perGuest", orElse("setup.policy.noLimit")],
  notificationsEnabled: ["setup.venue.confirmations", onOff],
  enabled: ["setup.venue.accepting", onOff],
};

const ONLINE: Fields = {
  enabled: ["onlinebooking.enabled.label", onOff],
  services: ["onlinebooking.services.legend", listOr("assistant.value.all")],
  weekdays: ["onlinebooking.days.legend", weekdays],
  minPartySize: ["onlinebooking.minParty", plain],
  maxPartySize: ["onlinebooking.maxParty", plain],
  leadTimeMinutes: ["onlinebooking.lead", plain],
  maxAdvanceDays: ["onlinebooking.horizon", orElse("onlinebooking.horizon.placeholder")],
  selfServiceCutoffMinutes: ["onlinebooking.cutoff", plain],
  maxOpenBookingsPerContact: ["onlinebooking.open", orElse("onlinebooking.open.placeholder")],
  publicZones: ["onlinebooking.zones.legend", listOr("assistant.value.empty")],
  showServiceNames: ["onlinebooking.serviceNames.label", onOff],
  privacyNoticeUrl: ["onlinebooking.privacy.label", plain],
  allowedOrigins: ["onlinebooking.origins.label", listOr("assistant.value.empty")],
};

const PROFILE: Fields = {
  publicProfileEnabled: ["publicprofile.enabled.label", onOff],
  street: ["publicprofile.label.street", plain],
  locality: ["publicprofile.label.locality", plain],
  postalCode: ["publicprofile.label.postalCode", plain],
  region: ["publicprofile.label.region", plain],
  country: ["publicprofile.label.country", plain],
  phone: ["publicprofile.label.phone", plain],
  websiteUrl: ["publicprofile.label.website", plain],
  bookingUrl: ["publicprofile.label.booking", plain],
  cuisine: ["publicprofile.label.cuisine", plain],
  priceRange: ["publicprofile.label.price", orElse("publicprofile.price.none")],
  latitude: ["publicprofile.label.latitude", plain],
  longitude: ["publicprofile.label.longitude", plain],
};

/** The settings sent that differ from what is set, in the order of the screen. */
function changedRows(fields: Fields, sent: Record<string, unknown>, current: object | undefined, words: Words): SetupRow[] {
  const now = record(current);
  return Object.entries(fields).flatMap(([name, [label, show]]) => {
    if (sent[name] === undefined) return [];
    const after = show(sent[name], words);
    if (!current) return [{ label: words.t(label), after }];
    const before = show(now[name], words);
    return before === after ? [] : [{ label: words.t(label), before, after }];
  });
}

type Dates = { from: string; to: string };

/** The same days as few ranges, in order: ranges that touch or overlap become one. */
function joined(ranges: Dates[]): Dates[] {
  const out: Dates[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1);
    if (!last || from > shiftIso(last.to, 1)) out.push({ from, to });
    else if (to > last.to) last.to = to;
  }
  return out;
}

/** The days of `ranges` that are in none of `taken`. */
function without(ranges: Dates[], taken: Dates[]): Dates[] {
  let left = joined(ranges);
  for (const cut of joined(taken)) {
    left = left.flatMap((range) => {
      if (cut.to < range.from || cut.from > range.to) return [range];
      const before = { from: range.from, to: shiftIso(cut.from, -1) };
      const after = { from: shiftIso(cut.to, 1), to: range.to };
      return [before, after].filter((part) => part.from <= part.to);
    });
  }
  return left;
}

/** Closed dates are sent as the whole list, so the card says only which days close and which open again. */
function closedDates(sent: unknown, current: object | undefined, { t }: Words): SetupRow[] {
  if (!Array.isArray(sent)) return [];
  const after = sent as Dates[];
  const before = (record(current).blockedDates as Dates[] | undefined) ?? [];
  const say = (ranges: Dates[]) =>
    ranges
      .map(({ from, to }) => (from === to ? shortDate(from) : t("setup.policy.blockedRange", { from: shortDate(from), to: shortDate(to) })))
      .join("; ");
  const closing = without(after, before);
  const opening = without(before, after);
  return [
    ...(closing.length ? [{ label: t("assistant.field.closes"), after: say(closing) }] : []),
    ...(opening.length ? [{ label: t("assistant.field.opensAgain"), after: say(opening) }] : []),
  ];
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The opening hours a call sets: a removal sets nothing, and a new service with no days is open every day. */
function sentHours(call: ToolCall, current: Service | undefined): Record<string, unknown> {
  if (call.name === "removeOpeningHours") return {};
  return current ? call.input : { ...call.input, days: call.input.days ?? null };
}

/** Why opening hours cannot be saved or removed: there is none of that name, or a new one lacks its times. */
function hoursBlocked(call: ToolCall, current: Service | undefined): MessageKey | undefined {
  if (call.name === "removeOpeningHours") return current ? undefined : "assistant.refused.hoursNotFound";
  const incomplete = !current && !(call.input.openStart && call.input.openEnd);
  return incomplete ? "assistant.refused.bothTimes" : undefined;
}

const listOf = (names: string[]) => new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
/** The weekday as a word of a sentence: "Thursday" or "jueves". Day 1 of January 2024 was a Monday. */
const weekdayWord = (day: number) => new Intl.DateTimeFormat(currentLocale(), { weekday: "long" }).format(new Date(2024, 0, day));

/** The hours as they will be once the change is applied, said as repeating every week: "Every Thursday, 4:00 PM–7:00 PM". */
function weeklyWords(call: ToolCall, current: Service | undefined, { t, time }: Words): string | undefined {
  if (call.name === "removeOpeningHours") return undefined;
  const sent = call.input;
  const start = text(sent.openStart) ?? current?.openStart;
  const end = text(sent.openEnd) ?? current?.openEnd;
  if (!start || !end) return undefined;
  const days = Array.isArray(sent.days) ? (sent.days as number[]) : (current?.days ?? []);
  const hours = { from: time(start), to: time(end) };
  if (days.length === 0 || days.length === 7) return t("assistant.hours.everyDay", hours);
  return t("assistant.hours.weekly", { ...hours, days: listOf([...days].sort((a, b) => a - b).map(weekdayWord)) });
}

function hoursChange(call: ToolCall, now: SetupNow, words: Words): SetupChange {
  const name = text(call.input.name) ?? "";
  const current = now.services?.find((service) => sameName(service.name, name));
  return {
    subject: current?.name ?? name,
    when: weeklyWords(call, current, words),
    rows: changedRows(HOURS, sentHours(call, current), current, words),
    blocked: hoursBlocked(call, current),
  };
}

function tableChange(call: ToolCall, now: SetupNow, words: Words): SetupChange {
  const { input } = call;
  const asked = text(input.table);
  const current = asked ? now.tables?.find((table) => table.id === tableId(asked, now.tables ?? [])) : undefined;
  const subject = current?.name || asked || text(input.name);
  if (current?.layoutOnly) return { subject, rows: [], blocked: "assistant.refused.extraTable" };
  if (asked && !current) return { subject, rows: [], blocked: "assistant.refused.tableNotFound" };
  if (call.name === "removeTable") return { subject, rows: [] };
  if (!asked && now.tables?.some((table) => sameName(table.name, text(input.name) ?? ""))) {
    return { subject, rows: [], blocked: "assistant.refused.tableNameTaken" };
  }
  const { name, ...rest } = input;
  return { subject, rows: changedRows(TABLE, current ? { name, ...rest } : rest, current, words) };
}

/** Whether a table that is there already is the one that was asked for, with what was said of it. */
const asAsked = (table: Table, asked: AskedTable) =>
  table.seats === asked.seats && (asked.zone === undefined || table.zone === asked.zone) && (asked.shape === undefined || table.shape === asked.shape);

/** Several new tables as one change: a line for each area. A name already used by another kind of table refuses it all. */
function tablesChange(call: ToolCall, now: SetupNow, words: Words): SetupChange {
  const asked = askedTables(tablesAsked(call));
  const subject = words.t("assistant.tables.subject", { count: asked.length });
  const twinOf = (one: AskedTable) => now.tables?.find((table) => sameName(table.name, one.name));
  const taken = asked.some((one) => {
    const twin = twinOf(one);
    return twin !== undefined && (twin.layoutOnly || !asAsked(twin, one));
  });
  if (taken) return { subject, rows: [], blocked: "assistant.refused.tableNameTaken" };
  return { subject, rows: areaLines(asked.filter((one) => !twinOf(one)), words.t) };
}

function memberChange(call: ToolCall, now: SetupNow, words: Words): SetupChange {
  const member = now.members?.find((one) => one.userId === call.input.userId);
  if (!member) return { rows: [], blocked: "errors.api.member_not_found" };
  return { subject: member.name, member, rows: changedRows({ role: ["assistant.field.role", role] }, call.input, member, words) };
}

export function setupChange(call: ToolCall, now: SetupNow, words: Words): SetupChange {
  const { input } = call;
  switch (changeKind(call)) {
    case "hoursSave":
    case "hoursRemove":
      return hoursChange(call, now, words);
    case "tableSave":
    case "tableRemove":
      return tableChange(call, now, words);
    case "tablesAdd":
      return tablesChange(call, now, words);
    case "bookingRules":
      return { rows: [...closedDates(input.blockedDates, now.settings, words), ...changedRows(RULES, input, now.settings, words)] };
    case "onlineBooking":
      return { rows: changedRows(ONLINE, input, now.settings, words) };
    case "publicProfile":
      return { rows: changedRows(PROFILE, input, now.settings, words) };
    case "memberRole":
    case "memberRemove":
      return memberChange(call, now, words);
    default:
      return { rows: [] };
  }
}
